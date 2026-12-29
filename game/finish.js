/* The finish over the picture: lights glow into the night, and dark gathers where things touch.
 * The street is drawn exactly as before, only into a texture first; so every colour stays what it was. */
import * as T from 'three';

const LEVELS = 5, quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false;
const pass = (uniforms, body) => new T.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 at;\n${body}` });
const texture = (options = {}) => new T.WebGLRenderTarget(1, 1, { depthBuffer: false, ...options });

export function polish(gl, { corners = true } = {}) {
  const picture = texture({ depthBuffer: true, samples: 4, depthTexture: new T.DepthTexture(1, 1) }), dark = texture(), glow = Array.from({ length: LEVELS }, () => texture({ type: T.HalfFloatType })), size = new T.Vector2();
  // three.js then writes the same bytes it would write on the screen: tone mapping, sRGB and all
  picture.isXRRenderTarget = true; Object.assign(picture.texture, { colorSpace: T.SRGBColorSpace, internalFormat: 'RGBA8' });
  const seen = { value: picture.texture }, depth = { value: picture.depthTexture }, back = { value: new T.Matrix4() }, reach = { value: new T.Vector2() };
  const DISTANCE = 'uniform sampler2D depth; uniform vec2 reach; float far(vec2 p) { float z = texture2D(depth, p).r * 2.0 - 1.0; return 2.0 * reach.x * reach.y / (reach.y + reach.x - z * (reach.y - reach.x)); }\n';

  // how much of the sky each point is cut off from, by what stands within a metre of it
  const shade = pass({ depth, back, reach, lens: { value: new T.Vector2() }, full: { value: size } }, `${DISTANCE} uniform mat4 back; uniform vec2 lens, full;
    vec3 place(vec2 p) { p = (floor(p * full + 0.25) + 0.5) / full; vec4 v = back * vec4(vec3(p, texture2D(depth, p).r) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
    void main() {
      vec3 p = place(at); float d = -p.z; if (d > 70.0) { gl_FragColor = vec4(1.0); return; }
      vec2 one = 2.0 / full; vec3 l = p - place(at - vec2(one.x, 0.0)), r = place(at + vec2(one.x, 0.0)) - p, b = p - place(at - vec2(0.0, one.y)), t = place(at + vec2(0.0, one.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t)); vec2 cell = mod(floor(gl_FragCoord.xy), 4.0); float spin = (cell.x * 4.0 + mod(cell.x * 2.0 + cell.y * 3.0, 4.0)) / 16.0, sum = 0.0;
      for (int i = 0; i < 12; i++) {
        float far_ = (float(i) + 0.5 + spin * 0.5) / 12.0, a = (float(i) * 2.4) + spin * 6.2832; vec2 q = at + vec2(cos(a), sin(a)) * lens * min(far_ * 1.1 / d, 0.16);
        vec3 v = place(q) - p; float gap = length(v); sum += max(0.0, dot(v / max(gap, 0.001), n) - 0.12 - 0.002 * d) * smoothstep(1.6, 0.5, gap);
      }
      gl_FragColor = vec4(mix(clamp(1.0 - sum / 12.0 * 4.2, 0.0, 1.0), 1.0, smoothstep(35.0, 70.0, d)));
    }`);
  // only what shines, then smaller and smaller, then added up again
  const from = { value: null }, texel = { value: new T.Vector2() };
  const bright = pass({ from, texel }, `uniform sampler2D from; uniform vec2 texel; vec3 lit(vec2 p) { vec3 c = texture2D(from, p).rgb; c *= c; float m = max(c.r, max(c.g, c.b)); return c * smoothstep(0.74, 1.0, m); }
    void main() { gl_FragColor = vec4((lit(at + texel * vec2(-1.0, -1.0)) + lit(at + texel * vec2(1.0, -1.0)) + lit(at + texel * vec2(-1.0, 1.0)) + lit(at + texel)) / 4.0, 1.0); }`);
  const smaller = pass({ from, texel }, `uniform sampler2D from; uniform vec2 texel; vec3 c(float x, float y) { return texture2D(from, at + texel * vec2(x, y)).rgb; }
    void main() { gl_FragColor = vec4(c(0.0, 0.0) * 0.5 + (c(-1.0, -1.0) + c(1.0, -1.0) + c(-1.0, 1.0) + c(1.0, 1.0)) * 0.125, 1.0); }`);
  const larger = pass({ from, texel }, `uniform sampler2D from; uniform vec2 texel; vec3 c(float x, float y) { return texture2D(from, at + texel * vec2(x, y)).rgb; }
    void main() { gl_FragColor = vec4(((c(-1.0, 0.0) + c(1.0, 0.0) + c(0.0, -1.0) + c(0.0, 1.0)) * 2.0 + c(-1.0, -1.0) + c(1.0, -1.0) + c(-1.0, 1.0) + c(1.0, 1.0)) / 12.0, 1.0); }`);
  Object.assign(larger, { transparent: true, blending: T.AdditiveBlending });
  const last = pass({ seen, depth, reach, dark: { value: dark.texture }, glow: { value: glow[0].texture }, corners: { value: 0 }, grain: { value: new T.Vector2() } }, `${DISTANCE} uniform sampler2D seen, dark, glow; uniform float corners; uniform vec2 grain;
    void main() {
      vec3 c = texture2D(seen, at).rgb;
      if (corners > 0.0) { // the shade is grainy: average it over its 4 x 4 pattern, but not across an edge
        float d = far(at), sum = 0.0, n = 0.0001;
        for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) { vec2 p = at + (vec2(float(x), float(y)) - 1.5) * grain; float k = step(abs(far(p) - d), 0.03 * d + 0.1); sum += texture2D(dark, p).r * k; n += k; }
        c *= mix(1.0, n < 0.5 ? 1.0 : sum / n, corners * (1.0 - smoothstep(0.7, 1.0, max(c.r, max(c.g, c.b))))); // lamps have no shade
      }
      vec3 g = 1.0 - exp(-texture2D(glow, at).rgb * 0.15); gl_FragColor = vec4(1.0 - (1.0 - c) * (1.0 - sqrt(g) * g / (g + 0.02)), 1.0);
    }`);

  const draw = (material, to) => { quad.material = material; gl.setRenderTarget(to); gl.render(quad, flat); };
  const fit = () => { gl.getDrawingBufferSize(size); if (picture.width === size.x && picture.height === size.y) return; const { x, y } = size, part = (t, k) => t.setSize(Math.max(1, x >> k), Math.max(1, y >> k)); part(picture, 0); part(dark, 1); glow.forEach((t, i) => part(t, i + 1)); last.uniforms.grain.value.set(1 / dark.width, 1 / dark.height); };
  return {
    cost: [0, 0], // draw calls and triangles of the street itself
    level: corners ? 2 : 1, // 2 both, 1 glow only, 0 the plain picture
    count() { this.cost = [gl.info.render.calls, gl.info.render.triangles]; },
    /* paint(onto) draws the street; without an eye (two pictures side by side) there is no shade */
    draw(paint, eye) {
      if (!this.level) { gl.setRenderTarget(null); paint(); this.count(); return; }
      fit(); gl.setRenderTarget(picture); paint(picture); this.count(); const auto = gl.autoClear; gl.autoClear = false; const shaded = this.level > 1 && !!eye;
      if (shaded) { back.value.copy(eye.projectionMatrixInverse); reach.value.set(eye.near, eye.far); shade.uniforms.lens.value.set(eye.projectionMatrix.elements[0] / 2, eye.projectionMatrix.elements[5] / 2); draw(shade, dark); }
      last.uniforms.corners.value = shaded ? 1 : 0;
      from.value = picture.texture; texel.value.set(0.5 / size.x, 0.5 / size.y); draw(bright, glow[0]);
      for (let i = 1; i < LEVELS; i++) { const a = glow[i - 1]; from.value = a.texture; texel.value.set(1 / a.width, 1 / a.height); draw(smaller, glow[i]); }
      for (let i = LEVELS - 1; i > 0; i--) { const a = glow[i]; from.value = a.texture; texel.value.set(1 / a.width, 1 / a.height); draw(larger, glow[i - 1]); }
      draw(last, null); gl.autoClear = auto;
    },
  };
}
