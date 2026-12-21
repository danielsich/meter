#version 300 es
precision highp float;
in vec3 ray;
in vec2 tex;
flat in vec4 tower; // stories, codex share, face (roof 2, park 3, trees 4/5), rank index
uniform vec3 eye;
uniform float picked;
out vec4 color;

const vec3 amber = vec3(1.,.61,.21);
const vec3 blue = vec3(.24,.73,1.);
const vec3 haze = vec3(.18,.32,.49);
float hash(vec2 p) {
  vec3 p3 = fract(p.xyx * vec3(.1031, .1030, .0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 landscape(vec3 dir) {
  float horizon = exp(-abs(dir.y)*6.);
  vec3 sky = mix(vec3(.016,.043,.095), haze, horizon);
  if(dir.y >= 0.) {
    vec2 stars = dir.xz / (dir.y + .4) * 225.;
    float starlight = step(.993,hash(floor(stars))) * (1.-smoothstep(.0,.32,length(fract(stars)-.5)));
    return sky + starlight * .65 * (1.-horizon);
  }
  float dist = -eye.y / dir.y;
  vec2 ground = eye.xz + dist * dir.xz;
  // Three lots per block, followed by a wider avenue.
  vec2 cell = mod(ground + 1.67, 3.34) - 1.67;
  vec2 d = min(abs(abs(cell)-.5), 1.67-abs(cell));
  float street = min(d.x, d.y);
  float across = d.x < d.y ? ground.y : ground.x;
  vec2 pixel = fwidth(ground);
  float aa = clamp(max(pixel.x,pixel.y), .0004,.05);
  vec3 base = vec3(.026,.054,.096);
  base += vec3(.07,.12,.17) * exp(-street*17.);
  base += vec3(.26,.39,.5) * (1.-smoothstep(.001,.002+aa,abs(street-.086)));
  float lane = 1.-smoothstep(.001,.002+aa,street);
  base += vec3(.45,.58,.7) * lane * step(.54,fract(across*6.));
  float lamp = length(vec2(abs(street-.068),fract(across*3.)/3.-.165));
  vec3 light = mix(blue,amber,step(.5, hash(floor(ground*3.))));
  base += light * (.52*exp(-lamp*34.) + 1.3*exp(-lamp*155.));
  return mix(base,sky,smoothstep(5.,30.,dist));
}

vec3 building() {
  float id = tower.w;
  float rows = tower.x;
  float height = rows * .042;
  bool roof = tower.z > 1.5;
  float share = tower.y;
  vec3 trim = share >= .5 ? blue : amber;
  vec2 edge = min(tex, 1.-tex);
  float border = min(edge.x, edge.y);
  float selected = float(abs(id-picked) < .1);
  vec3 paint = mix(vec3(.042,.083,.15),vec3(.11,.193,.29),tex.y);
  if (tower.z >= 4.) {
    paint = tower.z == 4. ? vec3(.09,.43,.33) : vec3(.34,.79,.53);
  } else if (tower.z == 3.) {
    paint = vec3(.07,.31,.23) + .09*hash(floor(tex*70.));
    vec2 pool = abs(tex-vec2(.36,.5))-vec2(.18,.33);
    if(max(pool.x,pool.y)<.022) paint = vec3(.67,.87,.82);
    if(max(pool.x,pool.y)<0.) paint = vec3(.08,.63,.74) + .12*sin(tex.y*160.+tex.x*28.);
    paint += trim * exp(-border*50.);
  } else if (roof) {
    paint = vec3(.09,.16,.24) + trim * (.1 + .21*exp(-border*10.));
    paint += trim * (1.-smoothstep(.0,.009,abs(border-.12))) * .42;
    paint += trim * exp(-border*76.) * 1.6;
  } else {
    vec2 grid = tex * vec2(9.,rows);
    vec2 pane = floor(grid);
    float seed = id*17.+tower.z*67.;
    float lit = hash(pane + seed);
    float floorLight = hash(vec2(pane.y,seed));
    vec3 tint = pane.y+.5 >= rows*(1.-share) ? blue : amber;
    vec2 size = min(fwidth(grid),vec2(.48));
    vec2 window = 1. - smoothstep(vec2(.31,.24)-size*.5,vec2(.31,.24)+size*.5, abs(fract(grid)-.5));
    float brightness = step(.62,lit*.65+floorLight*.35);
    if(rows == 1. && mod(pane.x,2.) == 0.) brightness = 1.;
    // Filter subpixel windows at a distance while keeping the full grid up close.
    float distant = smoothstep(.5,1.8,fwidth(grid.y));
    brightness = mix(brightness,.33,distant);
    vec3 glass = mix(vec3(.07,.16,.26), vec3(.28,.44,.62), lit) * (.44+.4*floorLight);
    vec3 shine = mix(tint,vec3(1.),.52*hash(pane+seed+8.)) * (.84+.46*lit);
    paint *= .65 + tower.z*.35;
    paint += mix(glass,shine,brightness) * window.x*mix(window.y,.48,distant);
    paint += tint * brightness * .115;
    paint += tint * .20 * exp(-edge.x*120.);
    paint += trim * 1.2 * exp(-(1.-tex.y)*max(.20,height)*55.);
    paint += trim * .48 * exp(-tex.y*height*14.);
    border = min(edge.x,edge.y*height/.7);
  }
  if (tower.z < 4.) paint += selected * (trim*.13 + vec3(1.) * exp(-border*145.));
  return mix(paint,haze,1.-exp(-.0022*dot(ray,ray)));
}

void main(){
  vec3 rgb = tower.w < 0. ? landscape(normalize(ray)) : building();
  color = vec4(rgb,1.);
}
