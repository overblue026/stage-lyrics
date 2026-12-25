#import <UIKit/UIKit.h>
#import "StageFiles.h"

@interface StageWriter : NSObject
+ (BOOL)capable:(NSDictionary *)plan;
- (instancetype)initWithPlan:(NSDictionary *)plan work:(NSURL *)work error:(NSError **)error;
- (void)append:(UIImage *)snapshot index:(NSInteger)index reply:(SLReply)reply;
- (void)finish:(SLReply)reply;
- (void)cancel;
@end
