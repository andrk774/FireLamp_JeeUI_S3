#pragma once
// Called on the render task. All HTTP work stays on the network task.
namespace studio {
  bool refreshFrame();
  void compose(LedFB<CRGB>& frame);
  void capture(LedFB<CRGB>& frame);
}
