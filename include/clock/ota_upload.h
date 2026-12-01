#pragma once
#include <algorithm>
#include <cstddef>
#include <cstdint>

namespace clockapp {
inline constexpr char firmwareModelTag[] = "W4HOME-MODEL:v1:vfd-desktop-clock/vfd-desktop-clock-esp32c3:END";
enum class OtaResult { ok, size, receive, invalidImage, wrongModel, flash, activate };

// Transfer only the declared body, keeping one chunk on the HTTP task's stack.
// finish() consumes the write handle even when image validation fails.
template<class Upload>
OtaResult installFirmware(Upload& upload, size_t length, size_t capacity) {
  if (!length || length > capacity) return OtaResult::size;
  uint8_t buffer[1024];
  size_t received = 0, matched = 0;
  constexpr size_t tagLength = sizeof(firmwareModelTag) - 1;
  while (received < length) {
    const size_t wanted = std::min(sizeof(buffer), length - received);
    const int count = upload.receive(buffer, wanted);
    if (count <= 0 || size_t(count) > wanted) {
      if (received) upload.abort();
      return OtaResult::receive;
    }
    if (!received) {
      if (buffer[0] != 0xe9) return OtaResult::invalidImage;
      if (!upload.begin()) return OtaResult::flash;
    }
    for (int i = 0; i < count && matched < tagLength; ++i) {
      // The initial 'W' occurs only once in the tag.
      if (buffer[i] == firmwareModelTag[matched]) ++matched;
      else matched = buffer[i] == firmwareModelTag[0] ? 1 : 0;
    }
    if (!upload.write(buffer, size_t(count))) {
      upload.abort();
      return OtaResult::flash;
    }
    received += size_t(count);
  }
  if (matched != tagLength) {
    upload.abort();
    return OtaResult::wrongModel;
  }
  if (!upload.finish(length)) return OtaResult::invalidImage;
  return upload.activate() ? OtaResult::ok : OtaResult::activate;
}
}
