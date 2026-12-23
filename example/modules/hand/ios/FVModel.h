#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface FVModel : NSObject
+ (NSArray<NSNumber *> *)embedding:(NSString *)path pixels:(NSArray<NSNumber *> *)pixels NS_SWIFT_NAME(embedding(_:pixels:));
@end
NS_ASSUME_NONNULL_END
