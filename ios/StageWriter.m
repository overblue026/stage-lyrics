#import "StageWriter.h"
#import <AVFoundation/AVFoundation.h>
#import <CoreVideo/CoreVideo.h>

static NSError *writerError(NSString *description) {
    return [NSError errorWithDomain:@"StageWriter" code:1 userInfo:@{NSLocalizedDescriptionKey:description}];
}
static NSDictionary *settings(NSDictionary *p) {
    return @{AVVideoCodecKey:AVVideoCodecTypeH264, AVVideoWidthKey:p[@"width"], AVVideoHeightKey:p[@"height"],
             AVVideoCompressionPropertiesKey:@{AVVideoAverageBitRateKey:p[@"bitrate"]?:@12000000,
                AVVideoExpectedSourceFrameRateKey:p[@"fps"], AVVideoMaxKeyFrameIntervalKey:@([p[@"fps"] intValue]*2),
                AVVideoAllowFrameReorderingKey:@NO, AVVideoProfileLevelKey:AVVideoProfileLevelH264HighAutoLevel}};
}
@implementation StageWriter {
    int _width,_height,_fps,_count,_frame;
    int64_t _audioSamples;
    CMTime _duration;
    AVAssetWriter *_writer;
    AVAssetWriterInput *_video,*_audio;
    AVAssetWriterInputPixelBufferAdaptor *_adaptor;
    NSFileHandle *_pcm;
    CMAudioFormatDescriptionRef _asbd;
    dispatch_queue_t _queue;
    BOOL _audioEnded,_stopped;
    NSString *_failure;
    SLReply _completion;
}
+ (BOOL)capable:(NSDictionary *)p {
    int w=[p[@"width"] intValue],h=[p[@"height"] intValue],fps=[p[@"fps"] intValue];
    if(![p[@"format"] isEqual:@"mp4"] || w<128||h<128||w>4096||h>4096||w*h>4096*2160||
       (w&1)||(h&1)||![@[@24,@25,@30,@50,@60] containsObject:@(fps)])return NO;
    NSURL *probe=[NSFileManager.defaultManager.temporaryDirectory URLByAppendingPathComponent:
        [NSUUID.UUID.UUIDString stringByAppendingString:@".mp4"]];
    AVAssetWriter *writer=[AVAssetWriter assetWriterWithURL:probe fileType:AVFileTypeMPEG4 error:NULL];
    BOOL possible=[writer canApplyOutputSettings:settings(p) forMediaType:AVMediaTypeVideo];
    [NSFileManager.defaultManager removeItemAtURL:probe error:NULL];
    return possible;
}
- (instancetype)initWithPlan:(NSDictionary *)p work:(NSURL *)work error:(NSError **)error {
    if(!(self=[super init]))return nil;
    if(![StageWriter capable:p]){*error=writerError(@"本机不支持此视频规格");return nil;}
    _width=[p[@"width"] intValue];_height=[p[@"height"] intValue];_fps=[p[@"fps"] intValue];_count=[p[@"count"] intValue];
    _duration=CMTimeMakeWithSeconds([p[@"to"] doubleValue]-[p[@"from"] doubleValue]+[p[@"tail"] doubleValue],240000);
    _queue=dispatch_queue_create("stage.asset-writer",DISPATCH_QUEUE_SERIAL);
    _writer=[AVAssetWriter assetWriterWithURL:[work URLByAppendingPathComponent:@"output.mp4"] fileType:AVFileTypeMPEG4 error:error];
    if(!_writer)return nil;
    _video=[AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:settings(p)];
    _video.expectsMediaDataInRealTime=NO;
    if(![_writer canAddInput:_video]){*error=writerError(@"视频编码器不可用");return nil;}
    [_writer addInput:_video];
    _adaptor=[AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:_video
       sourcePixelBufferAttributes:@{(id)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA),
                                    (id)kCVPixelBufferWidthKey:@(_width),(id)kCVPixelBufferHeightKey:@(_height),
                                    (id)kCVPixelBufferCGBitmapContextCompatibilityKey:@YES,
                                    (id)kCVPixelBufferIOSurfacePropertiesKey:@{}}];
    NSURL *pcm=[work URLByAppendingPathComponent:@"audio.pcm"];
    _audioEnded=![NSFileManager.defaultManager fileExistsAtPath:pcm.path];
    if(!_audioEnded){
        _pcm=[NSFileHandle fileHandleForReadingFromURL:pcm error:error];
        if(!_pcm)return nil;
        AudioStreamBasicDescription fmt={.mSampleRate=48000,.mFormatID=kAudioFormatLinearPCM,
            .mFormatFlags=kLinearPCMFormatFlagIsSignedInteger|kLinearPCMFormatFlagIsPacked,
            .mBytesPerPacket=4,.mFramesPerPacket=1,.mBytesPerFrame=4,.mChannelsPerFrame=2,.mBitsPerChannel=16};
        OSStatus result=CMAudioFormatDescriptionCreate(kCFAllocatorDefault,&fmt,0,NULL,0,NULL,NULL,&_asbd);
        if(result){*error=writerError(@"PCM 格式不可用");return nil;}
        _audio=[AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeAudio outputSettings:
                @{AVFormatIDKey:@(kAudioFormatMPEG4AAC), AVSampleRateKey:@48000,
                  AVNumberOfChannelsKey:@2,AVEncoderBitRateKey:@192000} sourceFormatHint:_asbd];
        _audio.expectsMediaDataInRealTime=NO;
        if(![_writer canAddInput:_audio]){*error=writerError(@"AAC 音频编码器不可用");return nil;}
        [_writer addInput:_audio];
    }
    if(![_writer startWriting]){*error=_writer.error?:writerError(@"无法开始写入 MP4");return nil;}
    [_writer startSessionAtSourceTime:kCMTimeZero];
    if(_audio) {
        __weak typeof(self) weak=self;
        [_audio requestMediaDataWhenReadyOnQueue:_queue usingBlock:^{[weak feedAudio];}];
    }
    return self;
}
- (void)dealloc { if(_asbd)CFRelease(_asbd); }
- (void)feedAudio {
    while(!_stopped&&!_audioEnded&&_audio.readyForMoreMediaData){
        @autoreleasepool{
            NSError *error=nil;
            NSData *bytes=[_pcm readDataUpToLength:16384 error:&error];
            if(!bytes.length){
                _failure=error.localizedDescription;
                _audioEnded=YES;
                [_pcm closeAndReturnError:NULL];
                [_audio markAsFinished];
                [self completeIfReady];
                return;
            }
            CMBlockBufferRef block=NULL;
            CMSampleBufferRef sample=NULL;
            size_t frames=bytes.length/4;
            OSStatus status=CMBlockBufferCreateWithMemoryBlock(NULL,NULL,bytes.length,NULL,NULL,0,bytes.length,0,&block);
            if(!status)status=CMBlockBufferReplaceDataBytes(bytes.bytes,block,0,bytes.length);
            if(!status)status=CMAudioSampleBufferCreateReadyWithPacketDescriptions(NULL,block,_asbd,frames,
                CMTimeMake(_audioSamples,48000),NULL,&sample);
            BOOL ok=!status&&[_audio appendSampleBuffer:sample];
            if(sample)CFRelease(sample);
            if(block)CFRelease(block);
            if(!ok){
                _audioEnded=YES;
                _failure=_writer.error.localizedDescription?:@"无法写入音频";
                [_audio markAsFinished];
                [self completeIfReady];return;
            }
            _audioSamples+=frames;
        }
    }
}
// The bottom guard is separate from the video rectangle. It lets a delayed
// WebKit composite be retried without recording an old frame or skipping time.
static int marker(CGImageRef image,int h) {
    size_t w=CGImageGetWidth(image), rows=CGImageGetHeight(image);
    unsigned char p[4]={0};
    CGColorSpaceRef cs=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef ctx=CGBitmapContextCreate(p,1,1,8,4,cs,kCGBitmapByteOrder32Big|kCGImageAlphaPremultipliedLast);
    CGColorSpaceRelease(cs);
    if(!ctx)return -1;
    CGFloat y=floor((h+2.)*rows/(h+4.));
    CGImageRef guard=CGImageCreateWithImageInRect(image,CGRectMake(w/2,y,1,1));
    if(guard){CGContextDrawImage(ctx,CGRectMake(0,0,1,1),guard);CGImageRelease(guard);}
    CGContextRelease(ctx);
    return (p[0]>>4)+16*(p[1]>>4)+256*(p[2]>>4);
}
- (void)append:(UIImage *)snapshot index:(NSInteger)index reply:(SLReply)reply {
    dispatch_async(_queue,^{[self write:snapshot index:index reply:reply];});
}
- (void)write:(UIImage *)snapshot index:(NSInteger)index reply:(SLReply)reply {
    if(_stopped||_failure||_writer.status!=AVAssetWriterStatusWriting||index!=_frame){
        reply(nil,_failure?:_writer.error.localizedDescription?:@"合成已中断");return;
    }
    if(!_video.readyForMoreMediaData){
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,5000000),_queue,^{[self write:snapshot index:index reply:reply];});
        return;
    }
    CGImageRef image=snapshot.CGImage;
    if(!image){reply(nil,@"舞台没有生成可用画面");return;}
    if(marker(image,_height)!=((_frame+1)&4095)){reply(@NO,nil);return;}
    CVPixelBufferRef pixel=NULL;
    if(!_adaptor.pixelBufferPool||CVPixelBufferPoolCreatePixelBuffer(NULL,_adaptor.pixelBufferPool,&pixel)!=kCVReturnSuccess){
        reply(nil,@"图像缓冲不足，请降低分辨率");return;
    }
    CVPixelBufferLockBaseAddress(pixel,0);
    CGColorSpaceRef cs=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef ctx=CGBitmapContextCreate(CVPixelBufferGetBaseAddress(pixel),_width,_height,8,
        CVPixelBufferGetBytesPerRow(pixel),cs,kCGBitmapByteOrder32Little|kCGImageAlphaPremultipliedFirst);
    CGColorSpaceRelease(cs);
    CGFloat rows=round(CGImageGetHeight(image)*_height/(double)(_height+4));
    CGImageRef clean=CGImageCreateWithImageInRect(image,CGRectMake(0,0,CGImageGetWidth(image),rows));
    BOOL valid=ctx&&clean;
    if(valid)CGContextDrawImage(ctx,CGRectMake(0,0,_width,_height),clean);
    if(ctx)CGContextRelease(ctx);
    if(clean)CGImageRelease(clean);
    CVPixelBufferUnlockBaseAddress(pixel,0);
    BOOL ok=valid&&[_adaptor appendPixelBuffer:pixel withPresentationTime:CMTimeMake(_frame,_fps)];
    CVPixelBufferRelease(pixel);
    if(!ok){reply(nil,_writer.error.localizedDescription?:@"视频写入失败");return;}
    _frame++;
    reply(@YES,nil);
}
- (void)completeIfReady {
    if(!_completion||!_audioEnded)return;
    SLReply done=_completion;
    _completion=nil;
    if(_failure){done(nil,_failure);return;}
    [_writer endSessionAtSourceTime:_duration];
    [_writer finishWritingWithCompletionHandler:^{
        BOOL completed=self->_writer.status==AVAssetWriterStatusCompleted;
        done(nil,completed?nil:(self->_writer.error.localizedDescription?:@"封装 MP4 失败"));
    }];
}
- (void)finish:(SLReply)reply {
    dispatch_async(_queue,^{
        if(self->_frame!=self->_count || self->_writer.status!=AVAssetWriterStatusWriting){
            reply(nil,self->_writer.error.localizedDescription?:@"帧数不匹配");return;
        }
        [self->_video markAsFinished];
        self->_completion=[reply copy];
        [self completeIfReady];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,30*NSEC_PER_SEC),self->_queue,^{
            if(self->_completion){
                SLReply done=self->_completion;self->_completion=nil;
                done(nil,@"音频写入超时");
            }
        });
    });
}
- (void)cancel {
    dispatch_async(_queue,^{
        self->_stopped=YES;
        if(self->_writer.status==AVAssetWriterStatusWriting)[self->_writer cancelWriting];
        [self->_pcm closeAndReturnError:NULL];
    });
}
@end
