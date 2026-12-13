import { terrainHeight } from '../web/js/world.js';
for (const a of process.argv.slice(2)) { const [x, z] = a.split(',').map(Number); console.log(a, terrainHeight(x, z).toFixed(1)); }
