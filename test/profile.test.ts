import assert from "node:assert/strict";
import { test } from "node:test";
import { findSnapName } from "../src/browser/profile.js";

const UBUNTU_LAUNCHER = "#!/bin/sh\nif ! [ -x /snap/bin/firefox ]; then\n  exit 1\nfi\nexec /snap/bin/firefox \"$@\"\n";

test("recognises a browser that Ubuntu installed as a snap", () => {
  assert.equal(findSnapName(["/usr/bin/firefox", "/usr/bin/firefox"], UBUNTU_LAUNCHER), "firefox");
  assert.equal(findSnapName(["/snap/bin/chromium", "/usr/bin/snap"], "\x7fELF"), "chromium");
  assert.equal(findSnapName(["/usr/bin/browser", "/snap/firefox/4848/usr/lib/firefox/firefox"], "\x7fELF"), "firefox");
});

test("leaves ordinary browsers alone", () => {
  assert.equal(findSnapName(["/usr/bin/google-chrome", "/opt/google/chrome/google-chrome"], "#!/bin/bash\nexec \"$HERE/chrome\" \"$@\"\n"), undefined);
  assert.equal(findSnapName(["/usr/lib/firefox/firefox", "/usr/lib/firefox/firefox"], "\x7fELF /snap/bin/firefox"), undefined);
});
