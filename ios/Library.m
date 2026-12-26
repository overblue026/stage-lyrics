#import "Library.h"
static BOOL allowed(NSURL *url) {
    NSString *host=url.host.lowercaseString;
    return [url.scheme isEqual:@"https"]&&!url.user&&!url.password&&!url.port&&
     ([@[@"api.amllhub.bikonoo.com",@"lrclib.net",@"itunes.apple.com"] containsObject:host]||
      [host hasSuffix:@".mzstatic.com"]);
}
@interface SearchRequest : NSObject<NSURLSessionDataDelegate>
@property(nonatomic,copy) SLReply done;
@property(nonatomic,strong) NSMutableData *bytes;
@end
@implementation SearchRequest
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))handler {
    handler(allowed(request.URL)?request:nil);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if(self.bytes.length+data.length>12*1024*1024)[task cancel];
    else [self.bytes appendData:data];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSInteger status=((NSHTTPURLResponse *)task.response).statusCode;
    if(error||status!=200)self.done(nil,error.localizedDescription?:@"曲库服务暂时不可用");
    else self.done([self.bytes base64EncodedStringWithOptions:0],nil);
    [session finishTasksAndInvalidate];
}
@end
static BOOL hashID(NSString *key) {
    return [key isKindOfClass:NSString.class]&&key.length==64&&[key rangeOfCharacterFromSet:
       [NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"].invertedSet].location==NSNotFound;
}
@implementation SLLibrary {
    NSURL *_root;
    NSFileManager *_fm;
}
- (instancetype)init {
    if((self=[super init])){
        _fm=NSFileManager.defaultManager;
        NSURL *support=[_fm URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
        _root=[support URLByAppendingPathComponent:@"Library" isDirectory:YES];
        [_fm createDirectoryAtURL:_root withIntermediateDirectories:YES attributes:nil error:NULL];
    }
    return self;
}
+ (void)lookup:(NSString *)address reply:(SLReply)reply {
    NSURL *url=[NSURL URLWithString:address];
    if(!allowed(url)){reply(nil,@"不允许的曲库地址");return;}
    SearchRequest *r=[SearchRequest new];r.done=reply;r.bytes=[NSMutableData data];
    NSURLSessionConfiguration *cfg=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    cfg.timeoutIntervalForResource=15;
    cfg.HTTPAdditionalHeaders=@{@"User-Agent":@"StageLyrics/2.1 (https://github.com/overblue026/stage-lyrics)"};
    NSURLSession *session=[NSURLSession sessionWithConfiguration:cfg delegate:r delegateQueue:nil];
    [[session dataTaskWithURL:url] resume];
}
- (id)operation:(NSDictionary *)d error:(NSError **)error {
    NSString *act=d[@"act"],*key=d[@"id"];
    NSURL *index=[_root URLByAppendingPathComponent:@"shows.json"];
    NSURL *backup=[_root URLByAppendingPathComponent:@"shows.json.prev"];
    if([act isEqual:@"load"]){
        NSURL *src=[d[@"previous"] boolValue]?backup:index;
        if(![_fm fileExistsAtPath:src.path])return nil;
        return [NSString stringWithContentsOfURL:src encoding:NSUTF8StringEncoding error:error];
    }
    if([act isEqual:@"save"]){
        if(![d[@"recover"] boolValue]&&[_fm fileExistsAtPath:index.path]){
            NSData *base=[NSData dataWithContentsOfURL:index options:0 error:error];
            if(!base||![base writeToURL:backup options:NSDataWritingAtomic error:error])return nil;
        }
        [d[@"text"] writeToURL:index atomically:YES encoding:NSUTF8StringEncoding error:error];
        return nil;
    }
    if([act isEqual:@"prune"]){
        NSSet *keep=[NSSet setWithArray:d[@"keep"]];
        unsigned long long bytes=0;
        for(NSString *name in [_fm contentsOfDirectoryAtPath:_root.path error:error]){
            if(!hashID(name)||[keep containsObject:name])continue;
            NSURL *url=[_root URLByAppendingPathComponent:name];
            unsigned long long n=[_fm attributesOfItemAtPath:url.path error:NULL].fileSize;
            if([_fm removeItemAtURL:url error:NULL])bytes+=n;
        }
        return @(bytes);
    }
    if(hashID(key)){
        NSURL *url=[_root URLByAppendingPathComponent:key];
        unsigned long long offset=[d[@"pos"] unsignedLongLongValue];
        if([act isEqual:@"has"])return @([_fm attributesOfItemAtPath:url.path error:NULL].fileSize==[d[@"size"] unsignedLongLongValue]);
        if([act isEqual:@"read"]){
            NSFileHandle *file=[NSFileHandle fileHandleForReadingFromURL:url error:error];
            if(!file)return nil;
            NSData *bytes=nil;
            if([file seekToOffset:offset error:error])bytes=[file readDataUpToLength:384*1024 error:error];
            [file closeAndReturnError:NULL];
            return [bytes base64EncodedStringWithOptions:0];
        }
        if([act isEqual:@"put"]){
            NSURL *temp=[url URLByAppendingPathExtension:@"part"];
            NSData *bytes=[[NSData alloc]initWithBase64EncodedString:d[@"bytes"] options:0];
            if(!offset)[_fm createFileAtPath:temp.path contents:nil attributes:nil];
            NSFileHandle *file=[NSFileHandle fileHandleForWritingToURL:temp error:error];
            if(!file)return nil;
            unsigned long long end=0;
            BOOL ok=[file seekToEndReturningOffset:&end error:error]&&end==offset&&bytes&&[file writeData:bytes error:error];
            [file closeAndReturnError:NULL];
            if(ok){
                if([d[@"last"] boolValue]){
                    if([_fm fileExistsAtPath:url.path])[_fm replaceItemAtURL:url withItemAtURL:temp backupItemName:nil options:0 resultingItemURL:NULL error:error];
                    else [_fm moveItemAtURL:temp toURL:url error:error];
                }
                return nil;
            }
        }
    }
    if(!*error)*error=[NSError errorWithDomain:@"StageLibrary" code:1 userInfo:@{NSLocalizedDescriptionKey:@"无效的素材或写入顺序错误"}];
    return nil;
}
@end
