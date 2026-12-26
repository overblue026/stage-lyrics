#import <PhotosUI/PhotosUI.h>
#import "Library.h"
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <AVFoundation/AVFoundation.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import "StageFiles.h"
#import "StageWriter.h"

@interface StageController : UIViewController <WKNavigationDelegate,WKUIDelegate,PHPickerViewControllerDelegate,UIDocumentPickerDelegate,WKScriptMessageHandlerWithReply>
@end

// WKUserContentController retains message handlers. Keep the controller weak
// so that disconnecting a scene releases every stage, security scope and file.
@interface Bridge : NSObject <WKScriptMessageHandlerWithReply>
@property(nonatomic,weak) StageController *owner;
@end
@implementation Bridge
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message replyHandler:(SLReply)reply {
    if(self.owner)[self.owner userContentController:controller didReceiveScriptMessage:message replyHandler:reply];
    else reply(nil,@"舞台已关闭");
}
@end

static void mainThread(dispatch_block_t block){
    if(NSThread.isMainThread)block();else dispatch_async(dispatch_get_main_queue(),block);
}
static BOOL validKey(NSString *key){return [key isKindOfClass:NSString.class]&&[[NSUUID alloc]initWithUUIDString:key]!=nil;}
static NSURL *entry(void){return [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html"];}

@implementation StageController {
    WKWebView *_control,*_capture,*_external;
    NSString *_renderKey,*_externalKey;
    StageFiles *_files;
    StageWriter *_writer;
    SLReply _folder,_pending,_photos;
    NSInteger _index;
    int _width,_height;
    UIWindow *_display;
}
- (BOOL)prefersStatusBarHidden{return YES;}
- (BOOL)prefersHomeIndicatorAutoHidden{return YES;}
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor=UIColor.blackColor;
    self.view.clipsToBounds=YES;
    _files=[StageFiles new];
    _control=[self web:self.view.bounds route:@""];
    _control.autoresizingMask=UIViewAutoresizingFlexibleWidth|UIViewAutoresizingFlexibleHeight;
    [self.view addSubview:_control];
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(disconnected:) name:UISceneDidDisconnectNotification object:nil];
    AVAudioSession *audio=AVAudioSession.sharedInstance;
    [audio setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault options:0 error:NULL];
    UIApplication.sharedApplication.idleTimerDisabled=YES;
}
- (void)dealloc { [_writer cancel]; }
- (WKWebView *)web:(CGRect)rect route:(NSString *)route {
    WKWebViewConfiguration *cfg=[WKWebViewConfiguration new];
    cfg.allowsInlineMediaPlayback=YES;
    cfg.mediaTypesRequiringUserActionForPlayback=WKAudiovisualMediaTypeNone;
    cfg.allowsPictureInPictureMediaPlayback=NO;
    cfg.preferences.javaScriptCanOpenWindowsAutomatically=NO;
    Bridge *bridge=[Bridge new];bridge.owner=self;
    [cfg.userContentController addScriptMessageHandlerWithReply:bridge contentWorld:WKContentWorld.pageWorld name:@"stage"];
    // The only variable in this script is a validated UUID with a fixed route.
    NSString *source=[NSString stringWithFormat:
        @"window.__stageIOS={library:true,route:'%@',invoke:async(name,data)=>{try{return await window.webkit.messageHandlers.stage.postMessage({name,json:JSON.stringify(data)})}catch(e){throw new Error(e?.message||String(e))}}};"
         "if(!crypto.randomUUID)crypto.randomUUID=()=>('10000000-1000-4000-8000-100000000000').replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));",route];
    [cfg.userContentController addUserScript:[[WKUserScript alloc]initWithSource:source injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    WKWebView *web=[[WKWebView alloc]initWithFrame:rect configuration:cfg];
    web.opaque=YES; web.backgroundColor=UIColor.blackColor;
    web.scrollView.bounces=NO;
    web.scrollView.contentInsetAdjustmentBehavior=UIScrollViewContentInsetAdjustmentNever;
    web.navigationDelegate=self;web.UIDelegate=self;
    [web loadFileURL:entry() allowingReadAccessToURL:entry().URLByDeletingLastPathComponent];
    return web;
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url=action.request.URL;
    BOOL trusted=url.isFileURL&&[url.standardizedURL.path isEqual:entry().standardizedURL.path]&&action.targetFrame.isMainFrame;
    decision(trusted?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completion {
    if(web!=_control){completion(NO);return;}
    UIAlertController *dialog=[UIAlertController alertControllerWithTitle:@"Stage Lyrics" message:message preferredStyle:UIAlertControllerStyleAlert];
    [dialog addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action){completion(NO);}]];
    [dialog addAction:[UIAlertAction actionWithTitle:@"继续" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action){completion(YES);}]];
    [self presentViewController:dialog animated:YES completion:nil];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    if(web==_control){
        [self stop];[self unmirror];[_files discard];
        [web reload];
    }else if(web==_capture){
        [self acknowledge:@"离屏舞台已中断，请降低分辨率"];
        [self relay:_control key:_renderKey message:@"{\"error\":\"离屏舞台已中断，请降低分辨率\"}" reply:nil];
    }else if(web==_external){[self dropDisplay];}
}
- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
    [picker dismissViewControllerAnimated:YES completion:nil];
    SLReply reply=_photos;_photos=nil;
    if(!reply)return;
    if(!results.count){reply(@[],nil);return;}
    NSURL *tmp=[_files.work URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
    NSError *err=nil;
    if(![NSFileManager.defaultManager createDirectoryAtURL:tmp withIntermediateDirectories:YES attributes:nil error:&err]){
        reply(nil,err.localizedDescription);return;
    }
    // Providers may remove their file as soon as the completion handler returns.
    // Copy serially to avoid loading an entire photo collection into RAM.
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        NSMutableArray *items=[NSMutableArray array];
        for(PHPickerResult *result in results){
            NSItemProvider *p=result.itemProvider;
            NSString *type=[p hasItemConformingToTypeIdentifier:UTTypeMovie.identifier]?UTTypeMovie.identifier:UTTypeImage.identifier;
            for(NSString *uti in p.registeredTypeIdentifiers){
                if([[UTType typeWithIdentifier:uti] conformsToType:[UTType typeWithIdentifier:type]]){type=uti;break;}
            }
            dispatch_semaphore_t wait=dispatch_semaphore_create(0);
            __block NSString *problem=nil;
            [p loadFileRepresentationForTypeIdentifier:type completionHandler:^(NSURL *source,NSError *error){
                @autoreleasepool {
                    NSString *ext=source.pathExtension.lowercaseString;
                    if(!ext.length)ext=[UTType typeWithIdentifier:type].preferredFilenameExtension;
                    BOOL convert=[@[@"heic",@"heif",@"tif",@"tiff",@"bmp"] containsObject:ext?:@""];
                    NSString *name=[NSString stringWithFormat:@"%@.%@",NSUUID.UUID.UUIDString,convert?@"jpg":ext];
                    NSURL *dest=[tmp URLByAppendingPathComponent:name];
                    NSError *failure=nil;
                    BOOL ok=NO;
                    if(source){
                        if(convert){
                            UIImage *image=[UIImage imageWithContentsOfFile:source.path];
                            if(image)ok=[UIImageJPEGRepresentation(image,0.96) writeToURL:dest options:0 error:&failure];
                        }else ok=[NSFileManager.defaultManager copyItemAtURL:source toURL:dest error:&failure];
                    }
                    if(!ok)problem=error.localizedDescription?:failure.localizedDescription?:@"无法读取照片，请先下载 iCloud 原件";
                    else [items addObject:@{@"path":name,@"name":[(p.suggestedName?:source.lastPathComponent).stringByDeletingPathExtension stringByAppendingPathExtension:dest.pathExtension]}];
                    dispatch_semaphore_signal(wait);
                }
            }];
            dispatch_semaphore_wait(wait,DISPATCH_TIME_FOREVER);
            if(problem){[NSFileManager.defaultManager removeItemAtURL:tmp error:NULL];reply(nil,problem);return;}
        }
        reply(@{@"folder":[self->_files grantPicked:tmp],@"items":items},nil);
    });
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    if(!_folder)return;
    _folder(urls.count?[_files grant:urls.firstObject]:nil,nil);_folder=nil;
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    if(_folder)_folder(nil,nil);
    _folder=nil;
}
- (void)unmirror {
    [_external removeFromSuperview];_external=nil;_externalKey=nil;
    _display.hidden=YES;_display=nil;
}
- (void)dropDisplay {
    [self unmirror];
    [_control evaluateJavaScript:@"window.dispatchEvent(new Event('stage-disconnected'))" completionHandler:nil];
}
- (void)disconnected:(NSNotification *)note {
    if(_display&&note.object==_display.windowScene)[self dropDisplay];
}
- (void)mirror:(NSString *)key reply:(SLReply)reply {
    UIWindowScene *target=nil;
    for(UIScene *scene in UIApplication.sharedApplication.connectedScenes){
        if([scene isKindOfClass:UIWindowScene.class]&&[scene.session.role isEqual:UIWindowSceneSessionRoleExternalDisplayNonInteractive]){
            target=(UIWindowScene *)scene;break;
        }
    }
    if(!target){reply(nil,@"请连接支持独立显示的显示器或投影仪");return;}
    [self unmirror];
    _display=[[UIWindow alloc]initWithWindowScene:target];
    _display.rootViewController=[UIViewController new];
    _externalKey=[key copy];
    _external=[self web:_display.bounds route:[NSString stringWithFormat:@"?surface=%@&external=1",key]];
    _external.autoresizingMask=UIViewAutoresizingFlexibleWidth|UIViewAutoresizingFlexibleHeight;
    [_display.rootViewController.view addSubview:_external];
    _display.hidden=NO;
    reply(nil,nil);
}
- (void)relay:(WKWebView *)destination key:(NSString *)key message:(NSString *)message reply:(SLReply)reply {
    if(!destination||!key||!message){if(reply)reply(nil,@"舞台已断开");return;}
    [destination callAsyncJavaScript:@"window.__stageRelay(key,body)" arguments:@{@"key":key,@"body":message}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id v,NSError *error){
            if(reply)reply(nil,error.localizedDescription);
        }];
}
- (void)acknowledge:(NSString *)error {
    SLReply reply=_pending;_pending=nil;
    if(reply)reply(nil,error);
}
- (void)stop {
    [self acknowledge:@"合成已取消"];
    [_capture stopLoading];[_capture removeFromSuperview];
    _capture=nil;_renderKey=nil;
    [_writer cancel];_writer=nil;
}
- (void)captureFrame:(NSInteger)index retries:(int)remaining {
    if(!_pending||index!=_index||!_capture)return;
    WKSnapshotConfiguration *snap=[WKSnapshotConfiguration new];
    snap.rect=_capture.bounds;
    snap.afterScreenUpdates=YES;
    snap.snapshotWidth=@((double)_width/_capture.window.screen.scale);
    StageWriter *current=_writer;
    [_capture takeSnapshotWithConfiguration:snap completionHandler:^(UIImage *image,NSError *error){
        if(current!=self->_writer||!self->_pending)return;
        if(error||!image){[self acknowledge:error.localizedDescription?:@"无法获取舞台画面"];return;}
        [current append:image index:index reply:^(id accepted,NSString *problem){
            mainThread(^{
                if(current!=self->_writer||index!=self->_index)return;
                if(problem||[accepted boolValue]){[self acknowledge:problem];return;}
                if(!remaining){[self acknowledge:@"无法确认画面编号，请保持应用在前台"];return;}
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,16000000),dispatch_get_main_queue(),^{
                    if(current==self->_writer)[self captureFrame:index retries:remaining-1];
                });
            });
        }];
    }];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message replyHandler:(SLReply)handler {
    SLReply reply=^(id value,NSString *problem){
        mainThread(^{handler(problem ? nil : (value ?: NSNull.null),problem);});
    };
    WKWebView *web=message.webView;
    if(!message.frameInfo.isMainFrame||!web||![message.body isKindOfClass:NSDictionary.class]){
        reply(nil,@"无效请求");return;
    }
    NSString *op=message.body[@"name"],*json=message.body[@"json"];
    if(![op isKindOfClass:NSString.class]||![json isKindOfClass:NSString.class]){reply(nil,@"无效指令");return;}
    NSDictionary *d=[NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:NULL];
    if(![d isKindOfClass:NSDictionary.class]){reply(nil,@"无效参数");return;}
    NSString *key=d[@"key"];
    if([op isEqual:@"relay"]&&validKey(key)){
        WKWebView *peer=[key isEqual:_renderKey]?_capture:[key isEqual:_externalKey]?_external:nil;
        if(!peer||(web!=peer&&web!=_control)){reply(nil,@"未连接到舞台");return;}
        [self relay:web==peer?_control:peer key:key message:d[@"body"] reply:reply];return;
    }
    if([op isEqual:@"paint"]&&web==_capture&&_pending&&[d[@"index"] integerValue]==_index){
        [self captureFrame:_index retries:12];reply(nil,nil);return;
    }
    if(web!=_control){reply(nil,@"仅控制台可以访问文件");return;}
    if([op isEqual:@"lookup"]){[SLLibrary lookup:d[@"url"] reply:reply];return;}
    if([op isEqual:@"photos"]){
        if(_photos||self.presentedViewController){reply(nil,@"请先完成当前选择");return;}
        PHPickerConfiguration *cfg=[PHPickerConfiguration new];
        cfg.selectionLimit=[d[@"multiple"] boolValue]?0:1;
        cfg.selection=PHPickerConfigurationSelectionOrdered;
        cfg.preferredAssetRepresentationMode=PHPickerConfigurationAssetRepresentationModeCurrent;
        cfg.filter=[d[@"mode"] isEqual:@"video"]?PHPickerFilter.videosFilter:
          [d[@"mode"] isEqual:@"mixed"]?[PHPickerFilter anyFilterMatchingSubfilters:@[PHPickerFilter.imagesFilter,PHPickerFilter.videosFilter]]:PHPickerFilter.imagesFilter;
        _photos=[reply copy];
        PHPickerViewController *picker=[[PHPickerViewController alloc]initWithConfiguration:cfg];
        picker.delegate=self;
        [self presentViewController:picker animated:YES completion:nil];
    }else if([op isEqual:@"folder"]){
        if(_folder||self.presentedViewController){reply(nil,@"请先完成当前选择");return;}
        _folder=[reply copy];
        UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc]initForOpeningContentTypes:@[UTTypeFolder] asCopy:NO];
        picker.delegate=self;
        [self presentViewController:picker animated:YES completion:nil];
    }else if([op isEqual:@"mirror"]&&validKey(key)){
        [self mirror:key reply:reply];
    }else if([op isEqual:@"unmirror"]){
        [self unmirror];reply(nil,nil);
    }else if([op isEqual:@"capable"]){
        reply(@([StageWriter capable:d]),nil);
    }else if([op isEqual:@"openSurface"]&&validKey(key)){
        [self stop];
        NSError *error=nil;
        _writer=[[StageWriter alloc]initWithPlan:d work:_files.work error:&error];
        if(!_writer){reply(nil,error.localizedDescription?:@"无法准备视频编码");return;}
        _width=[d[@"width"] intValue];_height=[d[@"height"] intValue];
        _renderKey=[key copy];
        _capture=[self web:CGRectMake(0,0,_width,_height+4) route:[@"?surface=" stringByAppendingString:key]];
        _capture.userInteractionEnabled=NO;
        _capture.accessibilityElementsHidden=YES;
        [self.view insertSubview:_capture belowSubview:_control];
        reply(@"WebKit · AVFoundation",nil);
    }else if([op isEqual:@"expect"]){
        if(!_capture||_pending){reply(nil,@"合成舞台未就绪");return;}
        _pending=[reply copy];
        _index=[d[@"index"] integerValue];
        [self relay:_capture key:_renderKey message:json reply:^(id v,NSString *problem){
            if(problem)[self acknowledge:problem];
        }];
    }else if([op isEqual:@"closeSurface"]){
        [self stop];reply(nil,nil);
    }else if([op isEqual:@"commit"]&&[d[@"output"] isEqual:@"video"]){
        if(!_writer){reply(nil,@"导出已中止");return;}
        [_writer finish:^(id v,NSString *problem){
            if(problem)reply(nil,problem);else [self->_files publish:reply];
        }];
    }else [_files handle:op data:d reply:reply];
}
@end

@interface StageScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic,strong) UIWindow *window;
@end
@implementation StageScene
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    if(![session.role isEqual:UIWindowSceneSessionRoleApplication])return;
    self.window=[[UIWindow alloc]initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController=[StageController new];
    [self.window makeKeyAndVisible];
}
@end
@interface StageApp : UIResponder <UIApplicationDelegate>
@end
@implementation StageApp
- (UISceneConfiguration *)application:(UIApplication *)application configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *cfg=[[UISceneConfiguration alloc]initWithName:nil sessionRole:session.role];
    cfg.delegateClass=StageScene.class;
    cfg.sceneClass=UIWindowScene.class;
    return cfg;
}
@end
int main(int argc,char *argv[]) {
    @autoreleasepool { return UIApplicationMain(argc,argv,nil,NSStringFromClass(StageApp.class)); }
}
