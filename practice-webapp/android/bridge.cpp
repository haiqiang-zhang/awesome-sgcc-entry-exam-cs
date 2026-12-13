#include <jni.h>
#include <node.h>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

extern "C" JNIEXPORT jint JNICALL
Java_io_github_haiqiangzhang_sgccpractice_MainActivity_startNode(
    JNIEnv* env, jclass, jstring dir) {
  const char* path = env->GetStringUTFChars(dir, nullptr);
  if (!path) return -1;
  const std::string home(path);
  env->ReleaseStringUTFChars(dir, path);
  setenv("HOME", home.c_str(), 1);
  setenv("TMPDIR", home.c_str(), 1);
  // Node needs writable contiguous argv storage, including both terminators.
  const std::string script = home + "/site/entry.mjs";
  std::vector<char> args(5 + script.size() + 1);
  std::memcpy(args.data(), "node", 5);
  std::memcpy(args.data() + 5, script.c_str(), script.size() + 1);
  char* argv[] = {args.data(), args.data() + 5, nullptr};
  return node::Start(2, argv);
}
