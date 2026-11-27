const fs = require('fs');
const Jimp = require('jimp');
const req = require('png-to-ico');
const pngToIco = req.default ? req.default : req;

const inputPath = 'C:\\Users\\aswin\\.gemini\\antigravity\\brain\\4e5fed5b-c360-4722-b8c3-2844041a3422\\ledger_v4_logo_1782123306762.png';
const tempPng = 'temp-logo.png';
const outputPath = 'build/icon.ico';

async function buildIcon() {
  try {
    const image = await Jimp.read(inputPath);
    await image.resize(256, 256).writeAsync(tempPng);
    
    const buf = await pngToIco(tempPng);
    fs.writeFileSync(outputPath, buf);
    console.log('Icon successfully created at', outputPath);
    
    fs.unlinkSync(tempPng);
  } catch (err) {
    console.error('Error creating icon:', err);
  }
}

buildIcon();
