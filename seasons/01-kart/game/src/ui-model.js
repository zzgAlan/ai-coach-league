// Voxel kit adapted from the supplied S1 art prototype. Dimensions are in metres.
const teams = [
  {main:"#ed3f29", dark:"#a82b23", edge:"#ff7450", pin:"#ffd36c", white:"#fff0cf",
   suit:"#c83123", helmet:"#f64b31", chin:"#bb3328", glove:"#f8dba5", id:"7"},
  {main:"#275bcb", dark:"#1e408e", edge:"#5986ed", pin:"#82dfed", white:"#e6f5ec",
   suit:"#264d9c", helmet:"#3677de", chin:"#244a92", glove:"#cfe9e4", id:"21"}
];
const metal="#888f8a", darkSteel="#46504f", rubber="#252d30";
const glyphs = {
  "0":["111","101","101","101","111"],
  "3":["111","001","111","001","111"],
  "4":["101","101","111","001","001"],
  "5":["111","100","111","001","111"],
  "6":["111","100","111","101","111"],
  "8":["111","101","111","101","111"],
  "9":["111","101","111","001","111"],
  "1":["010","110","010","010","111"],
  "2":["111","001","111","100","111"],
  "7":["111","001","010","010","010"]
};

function noseNumber(b, cx, z, t) {
  // The top of the numeral faces the driver so it reads upright from in front of the nose.
  const cell = 0.033;
  const count = t.id.length*4-1;
  b(cx,0,z,0.21,Math.max(0.16,(count+1.4)*cell),0.012,t.white);
  for (let j=0;j<t.id.length;j++) {
    const glyph=glyphs[t.id[j]];
    for (let row=0;row<glyph.length;row++) {
      for (let col=0;col<3;) {
        if (glyph[row][col]!=="1") { col++; continue; }
        let end=col+1;
        while (end<3 && glyph[row][end]==="1") end++;
        b(cx+(row-2)*cell,(4*j+0.5*(col+end)-count/2)*cell,z+0.008,
          cell*0.98,(end-col)*cell,0.006,"#263944");
        col=end;
      }
    }
  }
}

function wheel(b, x, y, rear, yaw) {
  const side=Math.sign(y), radius=rear?0.234:0.221, width=rear?0.269:0.238;
  const c=Math.cos(yaw), s=Math.sin(yaw);
  const rotated=(dx,dy,z,l,w,h,col) => b(x+dx*c-dy*s,y+dx*s+dy*c,z,l,w,h,col,yaw);
  // Five stacked rubber casts give a stepped circular side profile with a flat contact patch.
  const chords=[0.61,0.91,1,0.91,0.61], breadth=[0.87,0.96,1,0.96,0.87];
  const h=2*radius/chords.length;
  for (let i=0;i<chords.length;i++) {
    rotated(0,0,h*(i+0.5),radius*2*chords[i],width*breadth[i],h,
      i===4 ? "#333b3c" : rubber);
  }
  // Recessed rim, stepped alloy centre and captive axle nut, on the outward face only.
  const face=side*(width/2+0.003);
  rotated(0,face,radius,0.214,0.018,0.131,"#555e60");
  rotated(0,face,radius,0.131,0.018,0.208,"#555e60");
  const rim=face+side*0.014;
  rotated(0,rim,radius,0.164,0.017,0.103,"#bec4ba");
  rotated(0,rim,radius,0.103,0.017,0.161,"#bec4ba");
  rotated(0,rim+side*0.009,radius,0.106,0.012,0.103,darkSteel);
  rotated(0,rim+side*0.017,radius,0.050,0.010,0.049,"#d5c394");
}

function runningGear(b, t, steer, brake) {
  b(-0.09,0,0.134,1.48,0.47,0.082,darkSteel);
  b(0.13,0,0.186,1.08,0.55,0.035,"#a4a79a");
  b(-0.666,0,0.231,0.076,1.13,0.069,metal);
  b(0.632,0,0.218,0.062,1.02,0.062,metal);

  for (const side of [-1,1]) {
    b(-0.13,side*0.285,0.177,1.10,0.052,0.063,t.dark);
    b(0.41,side*0.308,0.209,0.48,0.037,0.046,metal,side*0.56);
    b(0.51,side*0.349,0.244,0.39,0.029,0.027,"#b9b9a8",side*0.68);
    b(-0.84,side*0.347,0.19,0.36,0.047,0.055,darkSteel,-side*0.42);


  }
  b(-1.035,0,0.195,0.090,0.96,0.091,"#394340");
  b(-1.035,0,0.251,0.065,0.82,0.021,metal);
  b(-1.082,0,0.212,0.015,0.18,0.050,brake>0.12 ? "#ff5937" : "#812e28");

  // Rear electric motor, finned case, chain guard and inverter occupy the space behind the driver.
  b(-0.788,-0.205,0.291,0.338,0.291,0.172,darkSteel);
  b(-0.787,-0.205,0.393,0.292,0.238,0.038,"#a8ada0");
  for (let i=0;i<4;i++) b(-0.902+i*0.076,-0.205,0.429,0.028,0.249,0.044,"#c3c6b2");
  b(-0.805,0.149,0.321,0.241,0.221,0.14,"#475452");
  b(-0.805,0.149,0.401,0.20,0.174,0.024,"#818f82");
  b(-0.785,0.279,0.280,0.283,0.048,0.061,"#b2a785");
  b(-0.616,-0.199,0.347,0.086,0.057,0.045,"#da8b43");
  b(-0.621,-0.110,0.321,0.044,0.201,0.039,"#dd9956");
}

function dartShell(b,t) {
  // Taper the centre fairing in x; leave daylight between its narrow tip and the wheel edges.
  const nose=[[0.420,0.206,0.400,0.350],[0.614,0.182,0.328,0.333],
              [0.786,0.160,0.255,0.309],[0.929,0.126,0.173,0.282],
              [1.037,0.090,0.095,0.258]];
  for (const [x,l,w,top] of nose) {
    b(x,0,(top+0.184)/2,l,w,top-0.184,t.main);
  }
  b(0.611,0,0.34,0.146,0.055,0.012,t.pin);
  b(0.786,0,0.316,0.148,0.051,0.012,t.pin);
  b(0.927,0,0.290,0.120,0.044,0.012,t.pin);
  for (const s of [-1,1]) {
    // Raked winglets plus an open front nerf bar; the wheels remain exposed.
    b(0.845,s*0.248,0.182,0.34,0.067,0.062,darkSteel,-s*0.51);
    b(0.903,s*0.303,0.228,0.305,0.137,0.063,t.dark,-s*0.53);
    b(0.912,s*0.308,0.275,0.257,0.105,0.040,t.main,-s*0.53);
    b(-0.090,s*0.421,0.257,0.72,0.161,0.177,t.main);
    b(-0.148,s*0.421,0.355,0.53,0.136,0.029,t.edge);
    b(0.308,s*0.391,0.263,0.159,0.140,0.119,t.main,-s*0.29);
    b(0.008,s*0.421,0.376,0.21,0.043,0.011,t.white);
  }
}

function blockShell(b,t) {
  // Broad sacrificial buffer, visibly separate from the square moulded nose above it.
  for (const s of [-1,1]) {
    b(0.763,s*0.313,0.191,0.47,0.057,0.066,metal);
    b(-0.093,s*0.426,0.262,0.73,0.205,0.179,t.dark);
    b(-0.062,s*0.430,0.345,0.64,0.185,0.101,t.main);
    b(-0.048,s*0.445,0.405,0.53,0.062,0.021,t.white);
    b(0.275,s*0.430,0.310,0.116,0.199,0.116,t.main);
    b(-0.401,s*0.430,0.308,0.096,0.190,0.133,t.main);
  }
  b(0.744,0,0.240,0.565,0.427,0.093,t.dark);
  b(0.624,0,0.312,0.418,0.389,0.097,t.main);
  b(0.938,0,0.263,0.226,1.014,0.109,t.main);
  b(1.054,0,0.190,0.092,1.080,0.116,"#323c3d");
  b(1.040,0,0.264,0.087,0.902,0.031,metal);
  b(0.949,0,0.328,0.143,0.488,0.029,t.edge);
  for (const s of [-1,1]) {
    b(0.948,s*0.433,0.329,0.17,0.097,0.039,t.pin);
    b(1.102,s*0.439,0.190,0.014,0.087,0.071,"#525b59");
  }
}

function driver(b,t,steer,wheelBoxBuild,armBox) {


  b(-0.281,0,0.454,0.341,0.366,0.259,t.suit);
  b(-0.288,0,0.573,0.275,0.431,0.101,t.suit);
  b(-0.276,0,0.633,0.206,0.211,0.045,"#353f40");
  for (const s of [-1,1]) {
    armBox(s,-0.275,s*0.210,0.541,0.218,0.100,0.133,t.helmet);
    armBox(s,-0.149,s*0.221,0.489,0.179,0.093,0.105,t.suit,-s*0.22);
    armBox(s,-0.008,s*0.209,0.455,0.183,0.093,0.085,t.suit,-s*0.28);
    armBox(s,0.11,s*0.169+steer*0.019,0.459,0.099,0.089,0.087,t.glove);
    b(-0.020,s*0.126,0.341,0.329,0.117,0.120,"#36464b");
    b(0.188,s*0.136,0.290,0.205,0.115,0.076,t.suit);
    b(0.309,s*0.143,0.269,0.108,0.117,0.068,darkSteel);
  }

  // Horizontal steering wheel with squared edges and an open centre.
  const yaw=steer*0.47, c=Math.cos(yaw), s=Math.sin(yaw);
  const wheelBox=(x,y,l,w) => wheelBoxBuild(0.168+c*x-s*y, s*x+c*y, 0.463,l,w,0.040,rubber,yaw);
  wheelBox(-0.068,0,0.032,0.267);
  wheelBox(0.068,0,0.032,0.267);
  wheelBox(0,-0.141,0.152,0.035);
  wheelBox(0,0.141,0.152,0.035);

  // High-volume team helmet, stepped crown, wraparound visor and projecting chin guard.
  const hx=-0.270;
  b(hx,0,0.706,0.313,0.332,0.101,t.chin);
  b(hx,0,0.842,0.407,0.424,0.196,t.helmet);
  b(hx-0.015,0,0.973,0.361,0.378,0.068,t.helmet);
  b(hx-0.020,0,1.024,0.291,0.306,0.035,t.helmet);
  b(hx-0.020,0,1.052,0.248,t.id==="7"?0.075:0.116,0.036,t.pin);
  // The blue driver has a paired white crown stripe; the red driver a single gold crest.
  if (t.id==="21") b(hx-0.020,0,1.063,0.249,0.045,0.012,t.helmet);
  b(hx+0.171,0,0.736,0.121,0.318,0.104,t.chin);
  b(hx+0.213,0,0.841,0.022,0.379,0.126,"#22343d");
  b(hx+0.220,-0.033,0.883,0.014,0.206,0.013,"#a2c7c8");
  for (const side of [-1,1]) {
    b(hx+0.128,side*0.214,0.850,0.154,0.017,0.098,"#253b47");
    b(hx+0.010,side*0.215,0.840,0.054,0.018,0.057,"#757f7e");
    b(hx-0.096,side*0.214,0.829,0.112,0.014,0.034,t.pin);
  }
}

export { teams, noseNumber, runningGear, dartShell, blockShell, wheel, driver };
