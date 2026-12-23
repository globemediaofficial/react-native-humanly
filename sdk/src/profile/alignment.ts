import type { Point } from "../core/Tracking";

// Canonical five-point crop used by OpenCV FaceRecognizerSF (112 x 112).
const template = [[38.2946,51.6963],[73.5318,51.5014],[56.0252,71.7366],[41.5493,92.3655],[70.7299,92.2041]];
export function alignedInput(image: { width: number; height: number; data: Uint8Array }, points: Point[]) {
  if (points.length !== 5 || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
    p.x < 0 || p.y < 0 || p.x >= image.width || p.y >= image.height)) throw Error("Invalid landmarks");
  const [left,right,nose,ml,mr] = points;
  if (right.x-left.x < 22 || ml.x >= mr.x || nose.y < Math.min(left.y,right.y) ||
      nose.y > Math.max(ml.y,mr.y)) throw Error("Use a clearer, closer face photo.");
  const cx=template.reduce((a,p)=>a+p[0],0)/5, cy=template.reduce((a,p)=>a+p[1],0)/5;
  const tx=points.reduce((a,p)=>a+p.x,0)/5, ty=points.reduce((a,p)=>a+p.y,0)/5;
  let a=0,b=0,norm=0;
  for(let i=0;i<5;i++){
    const x=template[i][0]-cx, y=template[i][1]-cy;
    const u=points[i].x-tx, v=points[i].y-ty;
    a+=x*u+y*v; b+=x*v-y*u; norm+=x*x+y*y;
  }
  a/=norm; b/=norm;
  const {width,height,data}=image, plane=112*112;
  if(data.length!==width*height*4) throw Error("Expected RGBA pixels");
  const tensor=new Float32Array(plane*3);
  for(let y=0;y<112;y++) for(let x=0;x<112;x++){
    const sx=tx+a*(x-cx)-b*(y-cy), sy=ty+b*(x-cx)+a*(y-cy);
    const ix=Math.floor(sx),iy=Math.floor(sy);
    if(ix<0||iy<0||ix+1>=width||iy+1>=height) continue;
    const dx=sx-ix,dy=sy-iy;
    for(let c=0;c<3;c++){
      const k=4*(iy*width+ix)+c,j=k+4*width;
      tensor[c*plane+y*112+x]=(1-dy)*((1-dx)*data[k]+dx*data[k+4])+dy*((1-dx)*data[j]+dx*data[j+4]);
    }
  }
  return tensor;
}

export function compareEmbeddings(a:Float32Array,b:Float32Array) {
  if(a.length!==128||b.length!==128) throw Error("Invalid SFace output");
  let dot=0,aa=0,bb=0;
  for(let i=0;i<128;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}
  const similarity=dot/Math.sqrt(aa*bb);
  if(!Number.isFinite(similarity)) throw Error("Invalid embedding");
  return similarity >= 0.45;
}
