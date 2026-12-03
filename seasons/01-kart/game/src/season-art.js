import roster from './data/season-teams.json';
export const seasonTeams = roster;
const registered = new Map(roster.map(team=>[team.teamId,team]));

export function seasonAppearance(id){
  const t=registered.get(id);
  if(!t)return null;
  return {...t,name:t.displayName,short:t.displayName,color:t.primaryColor,driver:t.driverName,
    flatArt:'./team-art/'+t.teamId+'/overhead.png',artManifest:'./team-art/'+t.teamId+'/manifest.json'};
}

export function populateAppearances(select){
  select.add(new Option('默认赛车',''));
  for(const t of roster)select.add(new Option(t.number+' · '+t.displayName+' / '+t.driverName,t.teamId));
}
