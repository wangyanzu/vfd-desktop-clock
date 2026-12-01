#pragma once
#include "clock/core.h"
#include "clock/retry.h"

namespace clockapp {
// Pure policy; the adapter owns Wi-Fi APIs. Automatic setup opens once per boot
// (or explicit request). Configured devices close setup after five minutes.
class NetworkPolicy {
 public:
  struct Actions { bool retry = false, openSetup = false, closeSetup = false; };
  void configure(uint32_t now, bool credentials) {
    hasCredentials_ = credentials;
    connected_ = false;
    disconnectedAt_ = attemptedAt_ = now;
    retryInterval_ = 10000;
    setupRetry_.reset();
    setupAllowed_ = true;
    if (setup_) setupAt_ = now;
  }
  void requestSetup() { setupAllowed_ = true; requested_ = true; setupRetry_.reset(); }
  void setupResult(bool opened, uint32_t now) {
    setup_ = opened;
    if (opened) {
      setupAt_ = now;
      requested_ = false;
      setupRetry_.reset();
    } else setupRetry_.failed(now);
  }
  Actions tick(uint32_t now, bool connected) {
    Actions actions;
    if (connected != connected_) {
      connected_ = connected;
      if (!connected) disconnectedAt_ = attemptedAt_ = now;
    }
    if (connected) retryInterval_ = 10000;
    else if (hasCredentials_ && elapsed(now, attemptedAt_, retryInterval_)) {
      actions.retry = true;
      attemptedAt_ = now;
      retryInterval_ = retryInterval_ < 30000 ? retryInterval_ * 2 : 60000;
    }
    if (setup_ && requested_) {
      setupAt_ = now;
      requested_ = false;
    }
    if (setup_ && hasCredentials_ && elapsed(now, setupAt_, 300000)) {
      actions.closeSetup = true;
      setup_ = false; setupAllowed_ = false;
    }
    actions.openSetup = !setup_ && setupAllowed_ && setupRetry_.ready(now) &&
        (requested_ || !hasCredentials_);
    return actions;
  }
  bool setupActive() const { return setup_; }
 private:
  bool hasCredentials_ = false, connected_ = false;
  bool setup_ = false, setupAllowed_ = true, requested_ = false;
  RetrySchedule setupRetry_;
  uint32_t disconnectedAt_ = 0, attemptedAt_ = 0, setupAt_ = 0;
  uint32_t retryInterval_ = 10000;
};
}
