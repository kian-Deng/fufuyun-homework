type Point={clientX:number;clientY:number};
export function imageDoubleTap(){
 let start:(Point&{time:number})|null=null,last:(Point&{time:number})|null=null;
 return {
  start(points:ArrayLike<Point>,time:number){if(points.length!==1){start=null;last=null;return;}start={clientX:points[0].clientX,clientY:points[0].clientY,time};},
  cancel(){start=null;last=null;},
  end(points:ArrayLike<Point>,time:number){
   const first=start;start=null;
   if(!first||points.length!==1||time-first.time>350||Math.hypot(points[0].clientX-first.clientX,points[0].clientY-first.clientY)>12){last=null;return false;}
   const point={clientX:points[0].clientX,clientY:points[0].clientY,time};
   if(last&&time-last.time<=330&&Math.hypot(point.clientX-last.clientX,point.clientY-last.clientY)<=24){last=null;return true;}
   last=point;return false;
  }
 };
}
