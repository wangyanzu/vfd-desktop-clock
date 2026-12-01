#include "clock/ota_upload.h"
#include <cassert>
#include <cstring>
#include <iostream>
#include <string>

using namespace clockapp;

struct Upload {
  std::string image = std::string(1, char(0xe9)) + "WW" + firmwareModelTag + "application";
  std::string written;
  size_t chunk = 5, read = 0;
  bool open = false, aborted = false, finished = false, activated = false;
  bool beginOk = true, writeOk = true, valid = true, activateOk = true;

  int receive(uint8_t* out, size_t size) {
    const size_t n = std::min({size, chunk, image.size() - read});
    std::memcpy(out, image.data() + read, n);
    read += n;
    return int(n);
  }
  bool begin() { assert(!open); return open = beginOk; }
  bool write(const uint8_t* bytes, size_t n) {
    assert(open);
    written.append(reinterpret_cast<const char*>(bytes), n);
    return writeOk;
  }
  void abort() { assert(open); aborted = true; open = false; }
  bool finish(size_t size) {
    assert(open && size == written.size());
    finished = true; open = false;
    return valid;
  }
  bool activate() { assert(finished && valid); return activated = activateOk; }
  OtaResult run() { return installFirmware(*this, image.size(), 4096); }
};

int main() {
  for (size_t chunk = 1; chunk <= sizeof(firmwareModelTag); ++chunk) {
    Upload upload;
    upload.chunk = chunk;
    assert(upload.run() == OtaResult::ok && upload.activated && !upload.open);
    assert(upload.written == upload.image);
  }
  Upload size;
  assert(installFirmware(size, 0, 4096) == OtaResult::size);
  assert(installFirmware(size, 4097, 4096) == OtaResult::size && !size.read);
  Upload broken;
  assert(installFirmware(broken, broken.image.size() + 1, 4096) == OtaResult::receive);
  assert(broken.aborted && !broken.finished && !broken.activated);
  Upload wrong;
  wrong.image.back() = 0;
  wrong.image[10] = 'x';
  assert(wrong.run() == OtaResult::wrongModel && wrong.aborted && !wrong.activated);
  Upload magic;
  magic.image[0] = 'x';
  assert(magic.run() == OtaResult::invalidImage && magic.written.empty());
  Upload begin;
  begin.beginOk = false;
  assert(begin.run() == OtaResult::flash && !begin.aborted && !begin.activated);
  Upload write;
  write.writeOk = false;
  assert(write.run() == OtaResult::flash && write.aborted && !write.activated);
  Upload corrupted;
  corrupted.valid = false;
  assert(corrupted.run() == OtaResult::invalidImage && corrupted.finished && !corrupted.activated);
  Upload boot;
  boot.activateOk = false;
  assert(boot.run() == OtaResult::activate && !boot.open);
  std::cout << "PASS: OTA chunk boundaries, size, interruption, model, flash and activation failures\n";
}
