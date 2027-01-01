/* A small path tracer. Each cover's own file supplies the scene: camera(), hit(), sky() and the sun. */
precision highp float;
precision highp int;
precision highp sampler2D;

uniform vec2 uSize;
uniform vec2 uTile;
uniform int uPass;
uniform int uSamples;
uniform float uShift;
uniform float uZoom;
uniform sampler2D uArt;
uniform vec4 uSpots[96];
uniform int uSpotCount;
out vec4 outColor;

uvec4 seed;
float rnd() {
  seed = seed * 1664525u + 1013904223u;
  seed.x += seed.y * seed.w; seed.y += seed.z * seed.x; seed.z += seed.x * seed.y; seed.w += seed.y * seed.z;
  seed ^= seed >> 16u;
  seed.x += seed.y * seed.w; seed.y += seed.z * seed.x; seed.z += seed.x * seed.y; seed.w += seed.y * seed.z;
  return float(seed.x >> 8u) / 16777216.0;
}

struct Hit { float t; vec3 n; vec3 color; float rough; float shine; vec3 glow; };
struct Camera { vec3 from; vec3 at; float fov; float aperture; float focus; };
struct Sun { vec3 to; vec3 light; float size; };

const float FAR = 1e5;

/** An sRGB colour as light. */
vec3 rgb(int hex) {
  vec3 c = vec3(float((hex >> 16) & 255), float((hex >> 8) & 255), float(hex & 255)) / 255.0;
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1, 0, 0, 0, c, s, 0, -s, c); }
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0, -s, 0, 1, 0, s, 0, c); }
mat3 turnZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0, -s, c, 0, 0, 0, 1); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

/** A rectangular light in the sky, soft at its edges, facing the origin. */
float softbox(vec3 rd, vec3 to, vec2 size, float feather) {
  vec3 f = normalize(to), r = normalize(cross(f, vec3(0.0, 1.0, 0.001))), u = cross(r, f);
  float d = dot(rd, f);
  if (d <= 0.0) return 0.0;
  vec2 p = abs(vec2(dot(rd, r), dot(rd, u)) / d) - size;
  return 1.0 - smoothstep(-feather, feather, max(p.x, p.y));
}

Camera camera();
Sun sun();
bool hit(vec3 ro, vec3 rd, out Hit h);
vec3 sky(vec3 rd);

//SCENE

void basis(vec3 n, out vec3 a, out vec3 b) {
  a = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0)));
  b = cross(n, a);
}
vec3 around(vec3 n, float cosine) {
  float phi = 6.2831853 * rnd(), s = sqrt(max(0.0, 1.0 - cosine * cosine));
  vec3 a, b;
  basis(n, a, b);
  return normalize(a * cos(phi) * s + b * sin(phi) * s + n * cosine);
}

vec3 trace(vec3 ro, vec3 rd) {
  vec3 light = vec3(0), carried = vec3(1);
  Sun s = sun();
  for (int bounce = 0; bounce < 7; bounce++) {
    Hit h;
    if (!hit(ro, rd, h)) { light += carried * sky(rd); break; }
    light += carried * h.glow;
    vec3 p = ro + rd * h.t;
    if (dot(h.n, rd) > 0.0) h.n = normalize(h.n - 1.02 * dot(h.n, rd) * rd);
    float fresnel = h.shine + (1.0 - h.shine) * (1.0 - 0.7 * h.rough) * pow(1.0 - max(dot(-rd, h.n), 0.0), 5.0);
    ro = p + h.n * 1e-3;
    if (h.shine > 0.0 && rnd() < fresnel) {
      float e = rnd(), a = h.rough * h.rough;
      vec3 m = around(h.n, sqrt((1.0 - e) / (1.0 + (a * a - 1.0) * e)));
      rd = reflect(rd, m);
      if (dot(rd, h.n) <= 0.0) break;
    } else {
      carried *= h.color;
      vec3 to = around(s.to, 1.0 - rnd() * (1.0 - cos(s.size)));
      float facing = dot(h.n, to);
      Hit shade;
      if (facing > 0.0 && !hit(ro, to, shade)) light += carried * s.light * facing;
      rd = around(h.n, sqrt(rnd()));
    }
    if (bounce > 2) {
      float keep = min(0.95, max(carried.r, max(carried.g, carried.b)));
      if (rnd() > keep) break;
      carried /= keep;
    }
  }
  return min(light, vec3(12.0));
}

void main() {
  vec2 pixel = gl_FragCoord.xy + uTile;
  seed = uvec4(uvec2(pixel), uint(uPass), 77u);
  rnd();
  Camera c = camera();
  vec3 f = normalize(c.at - c.from), r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f);
  vec3 sum = vec3(0);
  for (int i = 0; i < uSamples; i++) {
    vec2 p = (2.0 * (pixel + vec2(rnd(), rnd()) - 0.5) - uSize) / uSize.y;
    p.x -= uShift;
    vec3 rd = normalize(f * c.fov * uZoom + r * p.x + u * p.y);
    vec3 focal = c.from + rd * (c.focus / dot(rd, f));
    float phi = 6.2831853 * rnd(), lens = c.aperture * sqrt(rnd());
    vec3 from = c.from + lens * (cos(phi) * r + sin(phi) * u);
    sum += trace(from, normalize(focal - from));
  }
  outColor = vec4(sum / float(uSamples), 1.0);
}
