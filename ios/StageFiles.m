#import "Library.h"
#import "StageFiles.h"
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSString *identifier(void) { return NSUUID.UUID.UUIDString; }
static BOOL component(NSString *s) {
    return [s isKindOfClass:NSString.class] && s.length && ![s isEqual:@"."] &&
        ![s isEqual:@".."] && [s rangeOfCharacterFromSet:
        [NSCharacterSet characterSetWithCharactersInString:@"/\\:"]].location == NSNotFound;
}
static NSError *failure(NSString *message) {
    return [NSError errorWithDomain:@"StageFiles" code:1 userInfo:@{NSLocalizedDescriptionKey:message}];
}

@implementation StageFiles {
    NSFileManager *_fm;
    NSMutableDictionary<NSString *, NSURL *> *_roots;
    NSMutableDictionary<NSString *, NSURL *> *_destinations;
    dispatch_queue_t _io;
    NSURL *_documents;
    NSString *_videoName;
    SLLibrary *_library;
    NSMutableSet *_picked;
}
- (instancetype)init {
    if ((self=[super init])) {
        _fm=NSFileManager.defaultManager;
        _documents=[_fm URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask].firstObject;
        _work=[_fm.temporaryDirectory URLByAppendingPathComponent:identifier() isDirectory:YES];
        [_fm createDirectoryAtURL:_work withIntermediateDirectories:YES attributes:nil error:NULL];
        _roots=[NSMutableDictionary dictionary];
        _library=[SLLibrary new];_picked=[NSMutableSet set];
        _destinations=[NSMutableDictionary dictionary];
        _io=dispatch_queue_create("stage.files", DISPATCH_QUEUE_SERIAL);
    }
    return self;
}
- (void)dealloc {
    for (NSURL *url in _roots.allValues) [url stopAccessingSecurityScopedResource];
    [_fm removeItemAtURL:_work error:NULL];
}
- (NSDictionary *)grant:(NSURL *)folder {
    [folder startAccessingSecurityScopedResource];
    NSString *key=identifier();
    @synchronized(_roots){_roots[key]=folder;}
    return @{@"root":key,@"name":folder.lastPathComponent};
}
- (NSDictionary *)grantPicked:(NSURL *)folder {
    NSDictionary *info=[self grant:folder];
    @synchronized(_roots){[_picked addObject:info[@"root"]];}
    return info;
}
- (NSURL *)resolve:(NSDictionary *)data error:(NSError **)error {
    NSURL *url;
    @synchronized(_roots){url=_roots[data[@"root"]];}
    NSArray *parts=data[@"path"];
    if(!url || ![parts isKindOfClass:NSArray.class] || parts.count>64){
        *error=failure(@"请重新选择本地演出文件夹"); return nil;
    }
    for (NSString *part in parts) {
        if(!component(part)){*error=failure(@"文件名不合法");return nil;}
        url=[url URLByAppendingPathComponent:part];
        NSDictionary *attr=[_fm attributesOfItemAtPath:url.path error:NULL];
        if([attr.fileType isEqual:NSFileTypeSymbolicLink]){*error=failure(@"不支持符号链接");return nil;}
    }
    return url;
}
- (NSURL *)unused:(NSString *)name {
    NSURL *url=[_documents URLByAppendingPathComponent:name];
    for (int i=2;[_fm fileExistsAtPath:url.path];i++) {
        NSString *next=[NSString stringWithFormat:@"%@ (%d).%@",name.stringByDeletingPathExtension,i,name.pathExtension];
        url=[_documents URLByAppendingPathComponent:next];
    }
    return url;
}
- (void)discard {
    for(NSString *name in @[@"audio.pcm",@"output.mp4"])
        [_fm removeItemAtURL:[_work URLByAppendingPathComponent:name] error:NULL];
}
- (void)publish:(SLReply)reply {
    dispatch_async(_io,^{
        NSError *error=nil;
        NSURL *file=[self->_work URLByAppendingPathComponent:@"output.mp4"];
        if(!self->_videoName){reply(nil,@"没有活动的导出");return;}
        NSURL *destination=[self->_documents URLByAppendingPathComponent:self->_videoName];
        [self->_fm moveItemAtURL:file toURL:destination error:&error];
        [self discard];
        self->_videoName=nil;
        reply(nil,error.localizedDescription);
    });
}
- (id)operation:(NSString *)op data:(NSDictionary *)d error:(NSError **)error {
    if([op isEqual:@"library"])return [_library operation:d error:error];
    if([op isEqual:@"releasePhotos"]){
        @synchronized(_roots) {
            NSString *key=d[@"root"];
            if([_picked containsObject:key]){
                NSURL *url=_roots[key];[url stopAccessingSecurityScopedResource];
                [_roots removeObjectForKey:key];[_picked removeObject:key];
                [_fm removeItemAtURL:url error:NULL];
            }
        }
        return nil;
    }
    NSString *output=d[@"output"];
    if ([op isEqual:@"destination"]) {
        NSString *name=d[@"name"];
        if(!component(name)||![name.pathExtension.lowercaseString isEqual:@"mp4"]){
            *error=failure(@"请提供有效的 MP4 文件名");return nil;
        }
        [self discard];
        _videoName=[self unused:name].lastPathComponent;
        return @{@"output":@"video",@"name":[@"文件 / 我的 iPhone 或 iPad / Stage Lyrics / " stringByAppendingString:_videoName]};
    }
    if([op isEqual:@"config"]){
        [d[@"text"] writeToURL:[self unused:@"playlist.json"] atomically:YES encoding:NSUTF8StringEncoding error:error];
        return nil;
    }
    BOOL pcm=[op isEqual:@"pcm"];
    if(pcm||[op isEqual:@"append"]){
        if(!pcm&&!_destinations[output]){*error=failure(@"输出已失效");return nil;}
        NSURL *tmp=[_work URLByAppendingPathComponent:pcm?@"audio.pcm":output];
        NSData *bytes=[[NSData alloc]initWithBase64EncodedString:d[pcm?@"bytes":@"data"] options:0];
        if(!bytes){*error=failure(@"数据不完整");return nil;}
        if(![_fm fileExistsAtPath:tmp.path])[_fm createFileAtPath:tmp.path contents:nil attributes:nil];
        NSFileHandle *file=[NSFileHandle fileHandleForWritingToURL:tmp error:error];
        if(!file)return nil;
        unsigned long long end=0;
        if([file seekToEndReturningOffset:&end error:error]){
            if(!pcm && end!=[d[@"pos"] unsignedLongLongValue])*error=failure(@"写入顺序不一致");
            else [file writeData:bytes error:error];
        }
        [file closeAndReturnError:NULL];
        return nil;
    }
    if([op isEqual:@"commit"]||[op isEqual:@"discard"]){
        if([output isEqual:@"video"]){[self discard];_videoName=nil;return nil;}
        NSURL *dest=_destinations[output];
        if(!dest)return nil;
        NSURL *tmp=[_work URLByAppendingPathComponent:output];
        if([op isEqual:@"commit"]){
            NSData *bytes=[NSData dataWithContentsOfURL:tmp options:NSDataReadingMappedIfSafe error:error];
            if(bytes)[bytes writeToURL:dest options:NSDataWritingAtomic error:error];
        }
        [_fm removeItemAtURL:tmp error:NULL];
        [_destinations removeObjectForKey:output];
        return nil;
    }
    NSURL *url=[self resolve:d error:error];
    if(!url)return nil;
    if([op isEqual:@"list"]){
        NSArray *children=[_fm contentsOfDirectoryAtURL:url includingPropertiesForKeys:@[NSURLIsDirectoryKey,NSURLIsSymbolicLinkKey] options:NSDirectoryEnumerationSkipsHiddenFiles error:error];
        NSMutableArray *result=[NSMutableArray array];
        for(NSURL *child in children){
            NSNumber *dir=nil,*link=nil;
            [child getResourceValue:&link forKey:NSURLIsSymbolicLinkKey error:NULL];
            if(link.boolValue)continue;
            [child getResourceValue:&dir forKey:NSURLIsDirectoryKey error:NULL];
            [result addObject:@{@"name":child.lastPathComponent,@"kind":dir.boolValue?@"directory":@"file"}];
        }
        return result;
    }
    if([op isEqual:@"stat"]){
        BOOL wantDir=[d[@"kind"] isEqual:@"directory"], isDir=NO;
        if(![_fm fileExistsAtPath:url.path isDirectory:&isDir]){
            if(![d[@"create"] boolValue])return nil;
            if(wantDir)[_fm createDirectoryAtURL:url withIntermediateDirectories:NO attributes:nil error:error];
            return @{@"size":@0};
        }
        if(wantDir!=isDir){*error=failure(@"素材文件类型不匹配");return nil;}
        NSDictionary *info=[_fm attributesOfItemAtPath:url.path error:error];
        NSString *mime=[UTType typeWithFilenameExtension:url.pathExtension].preferredMIMEType;
        return @{@"size":@(info.fileSize),@"mime":mime?:@""};
    }
    if([op isEqual:@"read"]){
        NSFileHandle *file=[NSFileHandle fileHandleForReadingFromURL:url error:error];
        if(!file)return nil;
        NSData *bytes=nil;
        if([file seekToOffset:[d[@"pos"] unsignedLongLongValue] error:error])
            bytes=[file readDataUpToLength:384*1024 error:error];
        [file closeAndReturnError:NULL];
        return [bytes base64EncodedStringWithOptions:0];
    }
    if([op isEqual:@"writing"]){
        NSSet *allowed=[NSSet setWithArray:[@"mp3 m4a wav flac ogg aac opus ttml lrc yrc xml eslrc jpg jpeg png webp avif gif apng mov webm mp4 m4v" componentsSeparatedByString:@" "]];
        if(![url.lastPathComponent isEqual:@"playlist.json"] && ![allowed containsObject:url.pathExtension.lowercaseString]){
            *error=failure(@"不支持此素材类型");return nil;
        }
        NSString *key=identifier();
        _destinations[key]=url;
        [_fm createFileAtPath:[_work URLByAppendingPathComponent:key].path contents:nil attributes:nil];
        return key;
    }
    *error=failure(@"未知文件操作");
    return nil;
}
- (void)handle:(NSString *)op data:(NSDictionary *)data reply:(SLReply)reply {
    dispatch_async(_io,^{
        @autoreleasepool {
            NSError *error=nil;
            id result=[self operation:op data:data error:&error];
            reply(result,error.localizedDescription);
        }
    });
}
@end
