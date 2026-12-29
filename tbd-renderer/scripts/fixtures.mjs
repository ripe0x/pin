import {typeProjects,gridIDs} from '../reference/dist/grid.mjs';
import {renderTable} from '../reference/dist/tables.mjs';
import {renderSilverSVG} from '../reference/dist/card-svg.mjs';
export const subjects=typeProjects();
export function reference(p,id){
  const d=renderTable(p,id,'grid',{frame:true,silver:true,nested:true});
  return {motif:d.frame.name,cells:d.frame.borderCells,density:d.frame.density,size:d.typography.size,ref:renderSilverSVG(d)}
}
export const examples=subjects.flatMap(({seed,title,artist,ids},projectIndex)=>gridIDs(ids[0]).map((id,i)=>({
  index:9*projectIndex+i,projectIndex,seed,title,artist,id,...reference(subjects[projectIndex],id)
})));
