"""nodejs-mobile v18.20.4 host and C++ compatibility changes for macOS + NDK r28."""
from pathlib import Path

# android-configure exports host_os=darwin, but v8.gyp checks for "mac" and
# chooses platform-linux.cc even for the host-only bytecode generator.
p = Path('core/out/tools/v8_gypfiles/v8_libbase.host.mk')
prefix = '$(obj).host/$(TARGET)/deps/v8/src/base/platform/platform-'
s = p.read_text()
if prefix + 'linux.o' in s:
    s = s.replace(prefix + 'linux.o', prefix + 'darwin.o ' + prefix + 'macos.o')
    p.write_text(s)
assert prefix + 'darwin.o' in s and prefix + 'macos.o' in s

src=Path('core/deps/v8/src/inspector')
p=src/'storage-16.h'
p.write_text('''#pragma once
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <string>
namespace v8_inspector {
// NDK 28 no longer supplies a generic std::char_traits<unsigned short>.
// Keep V8's uint16_t storage and API without specializing std templates.
struct StorageTraits16 : std::char_traits<char16_t> {
  using char_type = uint16_t;
  static void assign(uint16_t& dst, const uint16_t& ch) { dst = ch; }
  static uint16_t* assign(uint16_t* dst, size_t n, uint16_t ch) {
    std::fill_n(dst, n, ch);
    return dst;
  }
  static int compare(const uint16_t* a, const uint16_t* b, size_t n) {
    for (size_t i = 0; i < n; ++i) {
      if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
  }
  static size_t length(const uint16_t* str) {
    size_t n = 0;
    while (str[n] != 0) ++n;
    return n;
  }
  static const uint16_t* find(const uint16_t* p, size_t n, uint16_t ch) {
    for (size_t i = 0; i < n; ++i) if (p[i] == ch) return p + i;
    return nullptr;
  }
  static uint16_t* move(uint16_t* dst, const uint16_t* src, size_t n) {
    if (n) std::memmove(dst, src, n * sizeof(uint16_t));
    return dst;
  }
  static uint16_t* copy(uint16_t* dst, const uint16_t* src, size_t n) {
    if (n) std::memcpy(dst, src, n * sizeof(uint16_t));
    return dst;
  }
};
using Storage16 = std::basic_string<uint16_t, StorageTraits16>;
}  // namespace v8_inspector
''')
for name in ['string-16.h','string-16.cc','string-util.cc','v8-string-conversions.h','v8-string-conversions.cc']:
 p=src/name
 s=p.read_text()
 if name.endswith('.h') and 'storage-16.h' not in s:s=s.replace('#include <string>','#include <string>\n#include "src/inspector/storage-16.h"')
 s=s.replace('std::basic_string<uint16_t>','Storage16').replace('std::basic_string<UChar>','Storage16')
 p.write_text(s)
