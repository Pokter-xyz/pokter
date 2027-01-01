/* A marble for each wallet that hired. Most rolled off; the yellow ones came round again. */
Camera camera() { return Camera(vec3(-1.5, 30.0, 11.5), vec3(0.0, 0.0, 0.15), 3.5, 0.3, 31.4); }
Sun sun() { return Sun(normalize(vec3(-1.0, 0.72, -0.62)), vec3(1.02, 0.96, 0.86), 0.03); }
vec3 sky(vec3 rd) {
  return vec3(0.34, 0.36, 0.41) * (0.5 + 0.5 * rd.y)
    + 2.6 * softbox(rd, vec3(-0.6, 1.0, -0.5), vec2(0.42, 0.42), 0.08);
}
bool hit(vec3 ro, vec3 rd, out Hit h) {
  h.t = FAR;
  if (rd.y < 0.0) h = Hit(-ro.y / rd.y, vec3(0, 1, 0), rgb(0xd8d0bc), 0.9, 0.0, vec3(0));
  for (int i = 0; i < uSpotCount; i++) {
    vec4 s = uSpots[i];
    vec3 o = ro - vec3(s.x, s.z, s.y);
    float b = dot(o, rd), c = dot(o, o) - s.z * s.z, disc = b * b - c;
    if (disc < 0.0) continue;
    float t = -b - sqrt(disc);
    if (t > 1e-4 && t < h.t) h = Hit(t, normalize(o + rd * t), s.w > 0.5 ? rgb(0xf3b806) : rgb(0x1a1b1e), 0.16, 0.05, vec3(0));
  }
  return h.t < FAR;
}
