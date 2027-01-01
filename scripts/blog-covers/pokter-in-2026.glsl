/* A field of agents seen from above, nearly all of them dark. The few that stand up and light up spell the year. */
const float TOP = 2.6;
const vec3 HALF = vec3(0.455, 0.0, 0.455);

Camera camera() {
  vec3 at = vec3(0.1, 0.6, 1.0);
  return Camera(at + 46.0 * normalize(vec3(-0.3, 1.0, 0.8)), at, 3.15, 0.8, 45.4);
}
Sun sun() { return Sun(normalize(vec3(-0.75, 0.62, -0.42)), vec3(1.75, 1.62, 1.42), 0.06); }
vec3 sky(vec3 rd) {
  return vec3(0.19, 0.18, 0.18) * (0.35 + 0.65 * max(rd.y, 0.0))
    + 1.9 * softbox(rd, vec3(0.5, 0.75, -1.0), vec2(0.9, 0.28), 0.12) * vec3(1.0, 0.97, 0.9)
    + 1.5 * softbox(rd, vec3(-0.15, 0.42, 1.0), vec2(1.1, 0.3), 0.15) * vec3(1.0, 0.72, 0.42);
}

bool lit(vec2 cell) {
  vec2 p = cell + vec2(17.0, 5.0);
  if (p.x < 0.0 || p.y < 0.0 || p.x > 33.0 || p.y > 10.0) return false;
  return texelFetch(uArt, ivec2(p), 0).r > 0.5;
}
float tall(vec2 cell) {
  if (lit(cell)) return 2.0 + 0.36 * hash(cell + 3.0);
  return 0.42 + 0.3 * sin(cell.x * 0.17 + cell.y * 0.09) * sin(cell.y * 0.23 - cell.x * 0.06) + 0.1 * hash(cell);
}

bool hit(vec3 ro, vec3 rd, out Hit h) {
  float t = 0.0;
  if (ro.y > TOP) { if (rd.y >= 0.0) return false; t = (TOP - ro.y) / rd.y; }
  for (int i = 0; i < 260; i++) {
    vec3 p = ro + rd * t;
    if (p.y > TOP + 0.01 && rd.y > 0.0) return false;
    if (p.y < 0.0) { h = Hit(t, vec3(0, 1, 0), vec3(0.008), 0.9, 0.0, vec3(0)); return true; }
    vec2 cell = floor(p.xz);
    float height = tall(cell);
    vec3 q = vec3(p.x - cell.x - 0.5, p.y - height * 0.5, p.z - cell.y - 0.5);
    vec3 b = vec3(HALF.x, height * 0.5, HALF.z) - 0.075;
    vec3 w = abs(q) - b;
    float d = length(max(w, 0.0)) + min(max(w.x, max(w.y, w.z)), 0.0) - 0.075;
    if (d < 4e-4) {
      vec3 n = normalize(max(w, 0.0) * sign(q) + vec3(0, 1e-5, 0));
      bool on = lit(cell);
      float v = hash(cell + 21.0);
      h = Hit(t, n, on ? rgb(0xf3b806) * (0.9 + 0.1 * v) : mix(rgb(0x0d0e11), rgb(0x191a1e), v), on ? 0.38 : 0.34 + 0.1 * v, 0.04, vec3(0));
      return true;
    }
    vec2 edge = (cell + step(0.0, rd.xz) - p.xz) / (rd.xz + 1e-7);
    t += max(2e-4, min(d, min(edge.x, edge.y) + 1e-3));
  }
  return false;
}
