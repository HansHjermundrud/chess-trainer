// Reads Lichess games (PGN) and keeps the first 24 moves of rapid games where both players are rated 1100 to 1599.
import {createInterface} from 'node:readline';import {createWriteStream} from 'node:fs';
const o=createWriteStream(process.argv[2]);let ev,w,b,r,n=0,k=0;
for await(const l of createInterface({input:process.stdin,crlfDelay:Infinity})){
 if(l[0]==='['){ if(l.startsWith('[Event '))ev=l.includes('Rapid');else if(l.startsWith('[WhiteElo'))w=+l.slice(11,-2);else if(l.startsWith('[BlackElo'))b=+l.slice(11,-2);else if(l.startsWith('[Result'))r=l.slice(9,-2);}
 else if(l[0]==='1'){n++;if(ev&&w>=1100&&w<1600&&b>=1100&&b<1600){const m=l.slice(0,2600).replace(/\{[^}]*\}/g,'').replace(/\d+\.+/g,'').replace(/[?!]/g,'').split(/\s+/).filter(x=>x&&!/^(1-0|0-1|1\/2-1\/2|\*)$/.test(x)&&!x.startsWith('{')).slice(0,24);if(m.length>=4){k++;o.write((r==='1-0'?'W':r==='0-1'?'B':'D')+' '+m.join(' ')+'\n')}}}
}
console.log('games read',n,'kept',k);
