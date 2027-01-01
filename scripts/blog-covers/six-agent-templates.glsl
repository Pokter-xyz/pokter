/* Six keys, one for each template, and the one to press first. */
const float PITCH = 2.16;

Camera camera() {
  vec3 at = vec3(0.1, 0.55, 0.12);
  return Camera(at + 19.0 * normalize(vec3(-0.4, 1.0, 0.7)), at, 5.5, 0.3, 18.0);
}
Sun sun() { return Sun(normalize(vec3(-0.9, 0.85, -0.25)), vec3(1.15, 1.09, 1.0), 0.07); }
vec3 sky(vec3 rd) {
  return vec3(0.26, 0.27, 0.3) * (0.45 + 0.55 * max(rd.y, 0.0))
    + 3.0 * softbox(rd, vec3(-0.35, 1.0, -0.9), vec2(0.8, 0.3), 0.1);
}

/** One key: sides that lean in, and a top worn into a shallow dish. */
float key(vec3 q) {
  float up = clamp(q.y / 1.25, 0.0, 1.0);
  float half_ = mix(1.0, 0.76, up);
  vec3 w = abs(vec3(q.x, q.y - 0.55, q.z + 0.05 * up)) - vec3(half_, 0.68, half_) + 0.2;
  float body = length(max(w, 0.0)) + min(max(w.x, max(w.y, w.z)), 0.0) - 0.2;
  float dish = length(q - vec3(0.0, 1.23 + 4.35, 0.0)) - 4.45;
  return max(body, -dish);
}

bool hit(vec3 ro, vec3 rd, out Hit h) {
  h.t = FAR;
  if (rd.y < 0.0) h = Hit(-ro.y / rd.y, vec3(0, 1, 0), rgb(0x131417), 0.5, 0.03, vec3(0));
  for (int i = 0; i < 6; i++) {
    vec3 at = vec3((float(i % 3) - 1.0) * PITCH, 0.0, (float(i / 3) - 0.5) * PITCH);
    vec3 o = ro - at;
    vec3 inv = 1.0 / rd, a = (vec3(-1.05, -0.02, -1.05) - o) * inv, b = (vec3(1.05, 1.3, 1.05) - o) * inv;
    vec3 lo = min(a, b), hi = max(a, b);
    float t = max(0.0, max(lo.x, max(lo.y, lo.z))), end = min(hi.x, min(hi.y, hi.z));
    if (end < t || t > h.t) continue;
    for (int k = 0; k < 130; k++) {
      vec3 q = o + rd * t;
      float d = key(q);
      if (d < 4e-4) {
        if (t >= h.t) break;
        vec2 e = vec2(1e-3, -1e-3);
        vec3 n = normalize(e.xyy * key(q + e.xyy) + e.yyx * key(q + e.yyx) + e.yxy * key(q + e.yxy) + e.xxx * key(q + e.xxx));
        vec3 color = i == 0 ? rgb(0xf3b806) : rgb(0xe6e1d4);
        if (n.y > 0.8) {
          vec2 uv = vec2(q.x, q.z + 0.05) / 1.3 + 0.5;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) color = mix(color, rgb(0x17181b), textureLod(uArt, vec2((float(i) + uv.x) / 6.0, uv.y), 0.0).a);
        }
        h = Hit(t, n, color, 0.42, 0.04, vec3(0));
        break;
      }
      t += d * 0.8;
      if (t > end) break;
    }
  }
  return h.t < FAR;
}
