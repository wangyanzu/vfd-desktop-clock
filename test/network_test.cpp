#include "clock/network_policy.h"
#include <cassert>
#include <iostream>
using namespace clockapp;
static void openSetup(NetworkPolicy& policy, uint32_t now, bool connected) {
  assert(policy.tick(now, connected).openSetup);
  policy.setupResult(true, now);
  assert(policy.setupActive());
}

int main(){
 NetworkPolicy fresh;fresh.configure(0,false);openSetup(fresh,0,false);assert(!fresh.tick(600000,false).closeSetup);
 NetworkPolicy configured;configured.configure(0,true);assert(!configured.tick(0,false).openSetup);assert(configured.tick(10000,false).retry);assert(!configured.tick(30000,false).openSetup);
 configured.requestSetup();openSetup(configured,30001,false);assert(!configured.tick(330000,false).closeSetup);assert(configured.tick(330001,false).closeSetup);assert(!configured.tick(360000,false).openSetup);
 configured.requestSetup();openSetup(configured,400000,true);assert(!configured.tick(460000,true).closeSetup);assert(configured.tick(700000,true).closeSetup);
 NetworkPolicy wrap;uint32_t start=UINT32_MAX-100;wrap.configure(start,true);wrap.requestSetup();openSetup(wrap,start,false);assert(wrap.tick(start+300000,false).closeSetup);
 NetworkPolicy firstBoot;
 firstBoot.configure(0, false);
 assert(firstBoot.tick(0, false).openSetup);
 firstBoot.setupResult(false, 0);
 assert(!firstBoot.setupActive() && !firstBoot.tick(999, false).openSetup);
 assert(firstBoot.tick(1000, false).openSetup);
 firstBoot.setupResult(false, 1000);
 assert(!firstBoot.tick(2999, false).openSetup);
 openSetup(firstBoot, 3000, false);

 NetworkPolicy maintenance;
 maintenance.configure(0, true);
 maintenance.requestSetup();
 assert(maintenance.tick(0, true).openSetup);
 maintenance.setupResult(false, 0);
 openSetup(maintenance, 1000, true);
 maintenance.requestSetup();
 const auto renewed = maintenance.tick(301000, true);
 assert(!renewed.openSetup && !renewed.closeSetup && maintenance.setupActive());
 assert(!maintenance.tick(600999, true).closeSetup);
 assert(maintenance.tick(601000, true).closeSetup);
 assert(!maintenance.tick(602000, true).openSetup);
 std::cout<<"PASS: first setup remains accessible, configured devices retry silently, explicit maintenance expiry and rollover\n";
}
