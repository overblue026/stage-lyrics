#import <Foundation/Foundation.h>
typedef void (^SLReply)(id value, NSString *error);

@interface StageFiles : NSObject
@property (nonatomic,readonly) NSURL *work;
- (NSDictionary *)grant:(NSURL *)folder;
- (NSDictionary *)grantPicked:(NSURL *)folder;
- (void)handle:(NSString *)op data:(NSDictionary *)data reply:(SLReply)reply;
- (void)publish:(SLReply)reply;
- (void)discard;
@end
