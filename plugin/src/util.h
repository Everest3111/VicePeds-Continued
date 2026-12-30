#pragma once
#include <cstdarg>
#include <cstdio>
#include <algorithm>
#include <string>
#include <vector>
#include "main.h"

// [menu] notifications: 0 shows no message of VicePeds at all, the log still has them.
inline bool g_notify = true;

// A corner notification, also written to ViceHook.log.
inline void notifyf(const char* fmt, ...) {
    static constexpr char kPrefix[] = "VicePeds: ";
    char text[256] = "VicePeds: ";
    const size_t prefix = sizeof(kPrefix) - 1;  // it was a fixed 15 (for "CharacterSwap: "), which hid every message
    va_list a;
    va_start(a, fmt);
    vsnprintf(text + prefix, sizeof(text) - prefix, fmt, a);
    va_end(a);
    if (g_notify) showNotification(text + prefix);
    logLine(text);
}

// A message to read in peace: ViceHook's stay 4.5 seconds, this one kNoticeMs on a card of our own (main.cpp draws it).
// They take turns, each for its whole time; one that is up or waits already isn't added again. "" takes all off. Script fiber only.
constexpr unsigned long long kNoticeMs = 10000;
inline std::vector<std::string> g_notices;  // the first is up
inline unsigned long long g_noticeSince = 0;  // when it was first drawn, 0 not yet
inline void notice(const char* text) {
    if (!*text) {
        g_notices.clear(), g_noticeSince = 0;
        return;
    }
    logLine((std::string("VicePeds: ") + text).c_str());
    if (!g_notify) return;
    if (std::find(g_notices.begin(), g_notices.end(), text) == g_notices.end()) g_notices.push_back(text);
}
