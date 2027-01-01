/* One coin turning over in the air, and a different coin each time it comes round. */
const int COINS = 5;
const float THICK = 0.13;
#define WALL rgb(0xd69f08)

Camera camera() { return Camera(vec3(0.0, 0.7, 17.0), vec3(0.05, 0.12, 0.0), 7.0, 0.2, 17.4); }
Sun sun() { return Sun(normalize(vec3(-0.55, 0.95, 0.75)), vec3(0.95, 0.9, 0.82), 0.1); }
vec3 sky(vec3 rd) {
  return vec3(0.44, 0.43, 0.41) * (0.55 + 0.45 * rd.y)
    + 3.2 * softbox(rd, vec3(-0.8, 1.0, 0.7), vec2(0.7, 0.35), 0.1)
    + 2.0 * softbox(rd, vec3(1.0, 0.15, 0.55), vec2(0.16, 0.9), 0.06);
}

void place(int i, out vec3 at, out mat3 turn) {
  float s = float(i) - 2.0;
  at = vec3(s * 1.55 - 0.22, 0.5 - 0.19 * s * s + 0.13 * s, 0.6 * s - 0.9);
  turn = turnY(0.42 * s - 0.06) * turnX(-0.2 + 0.1 * s) * turnZ(-0.14 * s);
}
vec2 faceUv(vec3 q, int i) {
  vec2 uv = vec2(q.x, -q.y) * 0.5 / 1.12 + 0.5;
  return vec2((float(i) + clamp(uv.x, 0.004, 0.996)) / float(COINS), uv.y);
}
float relief(vec3 q, int i) { return textureLod(uArt, faceUv(q, i), 2.0).a; }

/** One coin lying in its own x-y plane: a rounded disc with a raised rim and a milled edge. */
float coin(vec3 q) {
  float r = length(q.xy);
  float mill = 0.008 * cos(atan(q.y, q.x) * 120.0) * smoothstep(1.06, 1.1, r);
  vec2 w = vec2(r - 1.1 - mill, abs(q.z) - THICK) + 0.05;
  float disc = length(max(w, 0.0)) + min(max(w.x, w.y), 0.0) - 0.05;
  float well = max(r - 0.985, THICK - 0.035 - abs(q.z));
  return max(disc, -well);
}

bool hit(vec3 ro, vec3 rd, out Hit h) {
  h.t = FAR;
  /* A backdrop that curves up from the floor. */
  float floorY = -1.9;
  if (rd.y < 0.0) {
    float t = (floorY - ro.y) / rd.y;
    if (t > 0.0 && ro.z + rd.z * t > -3.0) h = Hit(t, vec3(0, 1, 0), WALL, 0.8, 0.0, vec3(0));
  }
  {
    float a = rd.y * rd.y + rd.z * rd.z;
    vec2 o = vec2(ro.y - (floorY + 4.0), ro.z + 3.0);
    float b = o.x * rd.y + o.y * rd.z, c = dot(o, o) - 16.0, disc = b * b - a * c;
    if (disc > 0.0) {
      float t = (-b + sqrt(disc)) / a;
      vec3 p = ro + rd * t;
      if (t > 0.0 && t < h.t && p.z <= -3.0 && p.y < floorY + 4.0) h = Hit(t, normalize(vec3(0, -(p.y - floorY - 4.0), -(p.z + 3.0))), WALL, 0.8, 0.0, vec3(0));
    }
    if (rd.z < 0.0) {
      float t = (-7.0 - ro.z) / rd.z;
      if (t > 0.0 && t < h.t && ro.y + rd.y * t >= floorY + 4.0) h = Hit(t, vec3(0, 0, 1), WALL, 0.8, 0.0, vec3(0));
    }
  }
  for (int i = 0; i < COINS; i++) {
    vec3 at; mat3 turn;
    place(i, at, turn);
    vec3 o = ro - at;
    float b = dot(o, rd), c = dot(o, o) - 1.28, disc = b * b - c;
    if (disc < 0.0) continue;
    float t = max(0.0, -b - sqrt(disc)), end = -b + sqrt(disc);
    if (end < 0.0 || t > h.t) continue;
    vec3 lo = o * turn, ld = rd * turn;
    for (int k = 0; k < 110; k++) {
      float d = coin(lo + ld * t);
      if (d < 4e-4) {
        if (t >= h.t) break;
        vec3 q = lo + ld * t;
        vec2 e = vec2(1e-3, -1e-3);
        vec3 n = normalize(e.xyy * coin(q + e.xyy) + e.yyx * coin(q + e.yyx) + e.yxy * coin(q + e.yxy) + e.xxx * coin(q + e.xxx));
        vec3 side = vec3(q.z < 0.0 ? -q.x : q.x, q.yz);
        vec4 face = textureLod(uArt, faceUv(side, i), 0.0);
        float r = length(q.xy);
        bool flatFace = abs(n.z) > 0.9 && r < 0.985;
        vec3 base = textureLod(uArt, vec2((float(i) + 0.5) / float(COINS), 0.03), 0.0).rgb;
        vec3 color = linear(flatFace ? face.rgb : base);
        if (flatFace) {
          float k1 = 0.012;
          vec2 g = vec2(relief(side + vec3(k1, 0, 0), i) - relief(side - vec3(k1, 0, 0), i), relief(side + vec3(0, k1, 0), i) - relief(side - vec3(0, k1, 0), i));
          if (q.z < 0.0) g.x = -g.x;
          n = normalize(n - vec3(g * 0.55, 0.0));
        }
        h = Hit(t, turn * n, color, 0.26, 0.06, vec3(0));
        break;
      }
      t += d * 0.85;
      if (t > end) break;
    }
  }
  return h.t < FAR;
}
