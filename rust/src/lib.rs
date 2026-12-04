//! Pustaka native Mixly. Dipanggil dari Kotlin lewat JNI (kelas dev.mixly.app.Native).

pub mod core;

use jni::objects::{JObject, JString};
use jni::sys::{jlong, jstring};
use jni::JNIEnv;
use std::path::Path;
use std::ptr;

fn to_jstring(env: &mut JNIEnv, s: &str) -> jstring {
    env.new_string(s).map(|o| o.into_raw()).unwrap_or(ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_dev_mixly_app_Native_cacheKey(
    mut env: JNIEnv,
    _this: JObject,
    url: JString,
) -> jstring {
    let url: String = match env.get_string(&url) {
        Ok(s) => s.into(),
        Err(_) => return ptr::null_mut(),
    };
    to_jstring(&mut env, &core::cache_key(&url))
}

#[no_mangle]
pub extern "system" fn Java_dev_mixly_app_Native_pruneCache(
    mut env: JNIEnv,
    _this: JObject,
    dir: JString,
    max_bytes: jlong,
) -> jlong {
    let dir: String = match env.get_string(&dir) {
        Ok(s) => s.into(),
        Err(_) => return 0,
    };
    let max = if max_bytes < 0 { 0 } else { max_bytes as u64 };
    core::prune_dir(Path::new(&dir), max).map(|n| n as jlong).unwrap_or(0)
}

#[no_mangle]
pub extern "system" fn Java_dev_mixly_app_Native_version(
    mut env: JNIEnv,
    _this: JObject,
) -> jstring {
    to_jstring(&mut env, concat!("rust-", env!("CARGO_PKG_VERSION")))
}
