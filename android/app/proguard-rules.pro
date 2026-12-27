# LocalMind AI ProGuard / R8 Rules
# Required by llama.rn (JSI / JNI native bindings)
-keep class com.rnllama.** { *; }

# Keep op-sqlite native bindings
-keep class com.op.sqlite.** { *; }

# Keep react-native-device-info native hooks
-keep class com.learnium.RNDeviceInfo.** { *; }

# Keep react-native-keychain
-keep class com.oblador.keychain.** { *; }
