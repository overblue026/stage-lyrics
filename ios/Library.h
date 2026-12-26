#import "StageFiles.h"
@interface SLLibrary : NSObject
- (id)operation:(NSDictionary *)d error:(NSError **)error;
+ (void)lookup:(NSString *)address reply:(SLReply)reply;
@end
