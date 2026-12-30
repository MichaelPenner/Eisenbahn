Import("env")


def compact_incflags(source, target, env, for_signature):
    paths = env.Flatten(env.get("CPPPATH", []))
    marker = "framework-arduinoespressif32-libs/esp32c6/include/"
    prefix_emitted = False
    out = []
    for p in paths:
        raw = getattr(p, "abspath", None)
        s = (raw if raw else env.subst(str(p))).replace("\\", "/")
        idx = s.lower().find(marker)
        if idx != -1:
            if not prefix_emitted:
                prefix = s[: idx + len(marker)]
                out.append(f'-iprefix "{prefix}"' if " " in prefix else f"-iprefix {prefix}")
                prefix_emitted = True
            sub = s[idx + len(marker) :]
            out.append(f'-iwithprefixbefore "{sub}"' if " " in sub else f"-iwithprefixbefore {sub}")
        else:
            out.append(f'-I"{s}"' if " " in s else f"-I{s}")
    return " ".join(out)


env["COMPACT_INCFLAGS"] = compact_incflags
env["_CPPINCFLAGS"] = "$( ${COMPACT_INCFLAGS} $)"
