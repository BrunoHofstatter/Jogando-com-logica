const d=(n,t)=>{const g=new Set;if(t<=0||n.length<t)return g;const r=(i,e,f)=>{if(f===t){g.add(e);return}for(let s=i;s<n.length;s++)r(s+1,e+n[s],f+1)};return r(0,0,0),g};export{d as g};
