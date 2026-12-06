const fs = require('fs');
const path = require('path');

const dir = 'js/modules';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));

const out = [];

files.forEach(file => {
  const filePath = path.join(dir, file);
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  lines.forEach((line, idx) => {
    // Look for occurrences of "plant" in HTML/text
    if (/plant/i.test(line)) {
      // Exclude pure variables / property accesses like .plant_id, plant_id:, currentPlantId, isPlantActive
      const stripped = line
        .replace(/plant_id/gi, '')
        .replace(/currentPlantId/gi, '')
        .replace(/source_plant_id/gi, '')
        .replace(/dest_plant_id/gi, '')
        .replace(/isPlantActive/gi, '')
        .replace(/getActivePlants/gi, '')
        .replace(/allPlants/gi, '')
        .replace(/plant_type/gi, '');
      if (/plant/i.test(stripped)) {
        out.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    }
  });
});

console.log(`Found ${out.length} lines with 'plant' in non-standard property contexts:`);
out.forEach(l => console.log(l.substring(0, 160)));

