// Conflict-free merge of two user documents (newest `u` wins per item; deletes are tombstones `x:1`). Used by server and client.
(function(g){
const nw=(a,b)=>(b.u||0)>(a.u||0)?b:a;
function ml(a,b,deep){const m=new Map();for(const x of a||[])m.set(x.id,x);for(const y of b||[]){const x=m.get(y.id);if(!x){m.set(y.id,y);continue}const r={...nw(x,y)};if(deep)r.topics=ml(x.topics,y.topics);m.set(y.id,r)}return[...m.values()]}
function mm(a,b){const o={...(a||{})};for(const k in b||{})if(!o[k]||(b[k].u||0)>(o[k].u||0))o[k]=b[k];return o}
function merge(a,b){if(!a)return b;if(!b)return a;const r={...nw(a,b)};
 r.profile=nw(a.profile||{},b.profile||{});r.settings=nw(a.settings||{},b.settings||{});r.subjects=ml(a.subjects,b.subjects,true);
 r.hist=ml(a.hist,b.hist);r.done=mm(a.done,b.done);r.plan=nw(a.plan||{u:0},b.plan||{u:0});r.u=Math.max(a.u||0,b.u||0);return r}
if(typeof module!='undefined')module.exports=merge;else g.mergeDoc=merge})(this);
