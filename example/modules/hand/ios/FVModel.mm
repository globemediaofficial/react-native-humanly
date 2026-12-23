#import "FVModel.h"
#include "onnxruntime_cxx_api.h"
#include <array>
#include <cmath>
#include <mutex>

@implementation FVModel
+ (NSArray<NSNumber *> *)embedding:(NSString *)path pixels:(NSArray<NSNumber *> *)pixels {
  constexpr size_t count = 3*112*112;
  if (pixels.count != count) return @[];
  try {
    static std::mutex mutex;
    std::lock_guard<std::mutex> guard(mutex);
    static Ort::Env env(ORT_LOGGING_LEVEL_ERROR, "FingerProfile");
    static std::unique_ptr<Ort::Session> session;
    if (!session) {
      Ort::SessionOptions options;
      options.SetIntraOpNumThreads(2);
      session = std::make_unique<Ort::Session>(env, path.fileSystemRepresentation, options);
    }
    std::vector<float> data(count);
    for(size_t i=0;i<count;i++) data[i]=pixels[i].floatValue;
    std::array<int64_t,4> shape{1,3,112,112};
    auto memory=Ort::MemoryInfo::CreateCpu(OrtArenaAllocator,OrtMemTypeDefault);
    auto tensor=Ort::Value::CreateTensor<float>(memory,data.data(),data.size(),shape.data(),shape.size());
    const char* names[]={"data"};
    const char* outputs[]={"fc1"};
    auto result=session->Run(Ort::RunOptions{nullptr},names,&tensor,1,outputs,1);
    if(result.at(0).GetTensorTypeAndShapeInfo().GetElementCount()!=128) return @[];
    const auto* v=result[0].GetTensorData<float>();
    NSMutableArray<NSNumber *> *vector=[NSMutableArray arrayWithCapacity:128];
    for(int i=0;i<128;i++) {
      if(!std::isfinite(v[i])) return @[];
      [vector addObject:@(v[i])];
    }
    return vector;
  } catch (...) { return @[]; }
}
@end
