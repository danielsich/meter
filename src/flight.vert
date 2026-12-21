#version 300 es
precision highp float;
layout(location=0) in vec3 point;
layout(location=1) in vec2 uv;
layout(location=2) in vec4 data;
uniform vec3 eye, forward, rightAxis, upAxis;
uniform float aspect, lens;
out vec3 ray;
out vec2 tex;
flat out vec4 tower;
void main(){
  tower = data;
  tex = uv;
  if (data.w < 0.) {
    // Background plane at infinity. Interpolate world-space view rays.
    gl_Position = vec4(point.xy, .99999, 1.);
    ray = forward * lens + rightAxis * point.x * aspect + upAxis * point.y;
  } else {
    ray = point - eye;
    float depth = dot(ray, forward);
    gl_Position = vec4(lens * dot(ray, rightAxis) / aspect, lens * dot(ray, upAxis),
                      depth * 1.0001 - .025, depth);
  }
}
