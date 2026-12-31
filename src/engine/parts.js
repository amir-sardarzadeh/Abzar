// The big parts. The full edition brings them along; the small one fetches them from their makers, once, when they are needed.
// Every file is pinned to one exact version: its size and SHA-256 are checked before it is used.
import { SPEECH_LANGS } from './lists.js';
const HF = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/', FF = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-', TTS = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-', MOZ = 'https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/';
const PAINT = 'https://huggingface.co/viliusl/minipaint-models/resolve/0c54b516aa95c0382c7302ccd11f94d0eb14b553/';
export const MOZ_LIST = 'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records';

// ffmpeg is a program, so every kind of computer has its own
const FFMPEG = {
  'win32-x64': [29581307, '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77'],
  'linux-x64': [29354986, 'bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa'],
  'darwin-arm64': [19246198, '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa'],
  'darwin-x64': [25296431, '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106']
};
// The transcriber's language files, by Telegram
const SPEECH = {
  'en-fa': [30111631, '026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411'],
  'fa': [35815690, '88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f'],
  'ar': [31288180, 'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3'],
  'ku': [36787158, '142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8'],
  'fr-de': [32274593, 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226'],
  'en-es-it-pt': [32201841, '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20'],
  'tr-az': [31313496, '8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78'],
  'en-ru-uk': [33400935, '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'],
  'hi-mr-ur': [31845582, 'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed'],
  'zh': [37248428, '533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59'],
  'ja': [38764152, 'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7'],
  'ko': [37771646, '90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0'],
  'nl-sv-no-da-is-af': [38278216, 'f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234'],
  'pl-cs-sk': [31813763, '66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd'],
  'ro-sq': [36809390, '3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91'],
  'hu-fi-et': [37774766, '1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353'],
  'el': [35845004, 'd3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361'],
  'he': [37799563, 'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365'],
  'id-ms': [31307736, '5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac'],
  'vi': [36794068, '57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe'],
  'th-lo': [36804870, '0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8'],
  'tg': [36742394, '362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69'],
  'ka-hy': [36813389, '28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b'],
  'uz': [34192838, '28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546'],
  'kk-ky': [37766858, '9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12'],
  'bn': [35834382, 'acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791']
};
// Mozilla's translation models: model, word list, vocabulary
const TRANSLATE = {
  'en-fa': [['model.enfa.intgemm.alphas.bin', '8e412aee-68b4-46cd-aa00-1e7357db24c1.bin', 17141051, '456ad3952bcc59d208c76baba4dcef340ee4239416bd760d6fec27f9a16228f8'], ['lex.50.50.enfa.s2t.bin', '8ec72d9b-f5b6-40bd-a23d-cedb2c757e92.bin', 3631332, '8542e7fb2bfa3a11b89f8392b8adb0dbbf863cd34569488b7c4535a91c3ae6b4'], ['vocab.enfa.spm', '203a10f4-6885-49c2-89e3-e7a4f3e3e738.spm', 843133, '6435d3d9d766159fe192ab90892540b438ad7adb7ab4ea4049f68d0b4cdea3bd']],
  'fa-en': [['model.faen.intgemm.alphas.bin', 'f4aff749-de66-43df-864e-0593eb932a5a.bin', 17141051, 'aa326306c177e11129de5bfeba518abc499c0b6005492766748a9c9ea6f4c712'], ['lex.50.50.faen.s2t.bin', '7b4ebd8f-771e-4324-86b4-17c6fb7d34fc.bin', 3896420, '4828cb060bd4375f8aabb85fed39c18aca52b738838394546f2ddbf707a6f28e'], ['vocab.faen.spm', 'b6d1420e-9622-4f1f-8997-6731d8a9fd73.spm', 843153, 'bf36943053883d6c0fc98c2985f676a0a37042e796bad0e3df0a813d9d5393f4']],
  'en-ar': [['model.enar.intgemm.alphas.bin', 'e282aa49-a77e-466e-b1b7-f98f34a9ea58.bin', 31561787, 'ae659d7045fc2e5d6ba50583586a5d94ee4358d92c019847e37b57a0e627faa8'], ['lex.50.50.enar.s2t.bin', 'd821aec4-485b-4747-b643-6e63cda5117d.bin', 3139692, '2b7194817c5dd9225ca90c0d908cc92e1d6d1f45625781a5feb037ac568d6a61'], ['vocab.enar.spm', '793d9667-7929-4375-855d-96bbed2f113d.spm', 863591, '8d93c54aa5e2044c416ec680b5ff9af0227bd698521666e8b1a1ea1b041fbae8']],
  'ar-en': [['model.aren.intgemm.alphas.bin', 'd66f948a-452f-45d4-adc1-e9cb9acb8766.bin', 31561787, '7b7af0282dc5f4d8805b9a298c2fa828967e3f09ca10f1942ebeea0b2cfc12fa'], ['lex.50.50.aren.s2t.bin', '856e509e-56c6-4b05-ab20-acd66650eaf0.bin', 4627200, '4b45f14dbea40d368093a13563fc1ca48457ee70c1291c82b206f3baff210081'], ['vocab.aren.spm', '2dc6ab68-1f3e-4149-9c7c-d3dc1e6f70c3.spm', 860035, '51b4ee3f828d10015464523d0b4f5a6c086b0b2a9bde716a581001cf6c260366']]
};
// Piper voices. `limit` is shown before the download and in Settings
const VOICE = {
  'en_US-ljspeech-medium': [21090429, '24dc3bd77dd48c291e52c297878d3437c9492f245d823d7f6a06c4bbb67f4b6b', 'English (LJ)', 'Public domain', ""],
  'fa_IR-amir-medium': [20666906, 'b79dbf0b6b9629a36fd541bfda83817ec12e2697557d87b918638445971eac46', 'Persian (Amir)', 'Recordings: CC0', "Built on a voice whose recordings are for research only: don't use it commercially."],
  'ar_JO-kareem-medium': [20968771, '215910431bbe8236b77242b19d869a4eda6073e9cd424bec45b6d4a59a790d82', 'Arabic (Kareem)', 'No licence stated for the recordings', "Built on a voice whose recordings are for research only: don't use it commercially."],
  'ku_TR-berfin_renas-medium': [23642539, 'e22c595b485c83ed44284fbe69ea439465650690c26d429e2243dfe23482bbec', 'Kurdish, Kurmanji (Berfin)', 'CC BY-NC 4.0, by rojanu', "For non-commercial use only, naming its maker (rojanu)."]
};

// The office editors come in one very big archive. Only the stretches of it that Abzar needs are fetched: where each starts, how long it is, its checksum
const OO = 'https://github.com/cryptpad/onlyoffice-editor/releases/download/v9.3.2+3/onlyoffice-editor.zip', X2T = 'https://github.com/cryptpad/onlyoffice-x2t-wasm/releases/download/v9.3.2+4/x2t.zip';
const STRETCH = [
  [222, 2287454, 'c2095386929d6251e3a4a893cdd8b229ad005a201400e1683eb3cae8319ca698'], [3224418, 1593237, 'a3f6b49d8804798cea908ebf00c77fe0e8f3c0472c8ce9edd479d5fc006d51b4'],
  [5786000, 6468, 'dafd0b7efdf2f458fe0f267b572715070ccc2f52ee65275cb15f46f160e4ea78'], [9265756, 814213, '3034f301c5003a6b9995a2ce7a523b64d2e5c68b18f3d32876b500d81b99588e'],
  [11143510, 75783, '0378851d555f4679aac1a9e170bda8891ab8274cf9a26bbb6ed4dfede90252e5'], [11750739, 78531, 'd0b3229eddb31edee8003323310de375f557e5d00ec59ae2e72772007f344da6'],
  [12449923, 168449, '11f87177a55ba52cac27f625118ec77f8d95fa343fe489d50009fc41fba96ab6'], [13297686, 2032926, 'aae18f918333195a850a8a756e6e69045508fd4c42309374f193ad07a1d8a6ad'],
  [17073219, 1155523, '2b12ee25df1a34ba445ad6aca6253e1e32192ce19f753f9a547423b6de913372'], [326654335, 152915, '740c30d5e75980f5e6feb2d7bfae26690c95556f36b0fa9fadb0d29349826c5c'],
  [327740340, 58129, '8473e866c653647b15db13b02f6a638e4b59a95672fa3bc0bd94b7b06424c265'], [328781565, 245588, 'f729c8e1fb93bff8c5fba5d80aad4e403c0a6ad9cd85587a29d6026f14cb30b3'],
  [329986392, 60255, '8f39606bec0e8d56ea3ac791a7eb992aee31411fb77ec27aac36411a1de677a6'], [330473601, 61668, 'a51d13660c3a000d10d5b7ca80889f951d0f82f96abace367d067f52fffff4a4'],
  [331027755, 131681, '06261fe5c3f5c6ff1fa712d51bd9569c93e8ef609648db40b54f9e8588484183'], [331702143, 1738380, 'ba8bf822a2397d5cbbf933418ece3f42b2b7b7a42d49ab42d7e64f7b336e6bd9'],
  [335062127, 5807, '2d2de7c95b4c9132539105c1cb3e7567ed2401d312106c622bcbfd658ba9b728'], [386429435, 158376, 'db224255b2599e2486fdb9c4d01b011d564cc768663b0f122b29e7342bcb5d9f'],
  [387466111, 6708, '47ad20972c11be164f7d00e54300d5f6da8b493eafddc3ff1e666c130a06af12'], [389522120, 745057, 'b219ca20c1caf51d5676637e9d207eefe02f8db351cb1527316a223f08d5caa3'],
  [390909307, 1155383, 'f4c05cb5ef830a430adecb149b42081c2f8261cd7b59b39df6c4c30f6b36ccd0'], [392494265, 1430004, 'fe77fae4bd5edae07a00a0df68704bb1637bcedb94191eb23a5f55b088355b48'],
  [395316540, 5815, '6755ebc21531c0738827411205c066526e9b9eeb6789ff27056b677dbcb2ed1a'], [428947410, 160318, 'e51488dd25c6f9bfcba8dcb82baf84c5e688c57d3c0955fd3b76dedd45948e74'],
  [432361999, 205262, '3507c5b3c4156f63bb3dd0c12b60ecebebd3f9ec74e0b11c79db22e18ad04ecf'], [436032085, 44319, 'f4f76e8ae0ccb06a91f8da46fe026004b8ad5b995498a741f021e3bb8cd8c4b1'],
  [461133889, 1572983, 'd7009bb63e1947381c8d107f61458b9d43bb2ce531ba5a81540e937334c1da9a'], [463854838, 1700270, 'f5ebea9e52b469cb97e2cd44acfa84fb94e0ca90d85902e8229a074bc1a4c1e9'],
  [473286762, 270960, 'd625a69c1f12289584b0ab36e3fe538c7c5747d61db38093b9519c6781dbc984'], [494081695, 1200346, '025c57955343e67166ee38698ae2a3e6c87e98b5813e1bf7ef288c34cc32052c'],
  [508310147, 402988, '644200678750a58d4832883c4597ae1308267187d9986d09ce0f95f4e328f604'], [518797274, 349980, '0466f931a6af9d437c4c56a9b517ddb666c2790f7b41547ac5219ec877f45181'],
  [521276722, 496936, '438e69567a22474f7a51a542cf565eab55c86f4e9ea285451787cd9c93fbbe58'], [527872737, 3973952, '57c9fa3828f1b6d425f7d555d268c55a19cc24445e51f49baa4eba4de28b33cc'],
  [534774615, 4374779, '1daac8299e9cbba1ee7ea0e8e3e0bf5c78553611e820efe9d8bf2c85a61f488a'], [542393715, 1984328, 'c52c3d8d5ec054a8603adf29e3dc9c3803b89e15737197dd4ad03b3936d5617c'],
  [546329026, 1437423, '2c205cc6695bdeae9e9474abfedb0f6c24378d5816bbae3f9dbbe4a34e1be97e'], [550266728, 732840, 'b7a76ba226946a2f963687fa8bc9a27c7500803f5bf66391697ad5695f23168b'],
  [553168871, 1301539, 'd68bfeb547d3183b13a02cd9b45f38138c2ce52af97bdb0bc09f314d155a33b1'], [574557501, 4184401, '4b7fedf3c65c2460d8c6c858670bad2b1ece439e162d4f81aeea037b1c4e7d60'],
  [581627258, 4971518, '30a6633ad868ebcc0b90f63b9a1f270c4f7bac9e310d5f285bba22488eaf0657'], [588712810, 2328400, '53cfbdfcc380c33117a849c1a17f0cedddedaf870afc5fbe5e71dcc43a044123'],
  [593145393, 2555490, 'fa346c89cd014bfd07fb23918c3b4987f969082a0477e411bb3e7dd5df3098fd'], [600462994, 5749364, '3c76207d9a499081e4af71be726dc6a922ec8fe0638c7e30a34f44a0948cfe71']
];
export const OFFICE_DROP = /\.(br|gz|map)$|\/$|\/help\/|-for-ie|\/ie\/|_ie\.js$|\/(mobile|embed|forms)\/|^sdkjs\/(visio|pdf\/src\/engine\/(cmap|drawingfile))|^web-apps\/apps\/(visioeditor|pdfeditor)\/|^fonts\/fonts\/(WenQuan|komorebi|OpenKhmer|NotoSansLao|Hind|arial|calibri)|^dictionaries\/(?!(en_US|en_GB|ar|de_DE|fr_FR|es_ES|it_IT|ru_RU)\/)|_thes\.|\/locale\/(?!(en|ar|fa|de|fr|es|it|ru|tr)\.json)/, OFFICE = 'office/complete'; // written when every piece is in place
const LANG = { en: 'English', fa: 'Persian', ar: 'Arabic' }, one = (url, [size, sha], to, un) => [{ url, size, sha, to, un }];
// `kind` is the computer, like win32-x64. `to` is where a file goes: a place under the assets, or for archives what is taken out of it and where that goes
export const partsFor = kind => [
  { id: 'ffmpeg', group: 'tools', name: 'Video and audio engine', by: 'FFmpeg', from: 'GitHub', licence: 'GPL 3', files: FFMPEG[kind] ? one(`${FF}${kind}.gz`, FFMPEG[kind], kind.startsWith('win') ? 'bin/ffmpeg.exe' : 'bin/ffmpeg', 'gz') : [] },
  { id: 'pandoc', group: 'tools', name: 'Document and e-book converter', by: 'Pandoc', from: 'npm', licence: 'GPL 2 or later', files: one('https://registry.npmjs.org/pandoc-wasm/-/pandoc-wasm-1.2.0.tgz', [17115966, '854727ed0cf00ea47fd611019faa340a9fe730eb3cc786e0faa20b3a22c754c8'], [['package/src/pandoc.wasm', 'pandoc.wasm']], 'tgz') },
  { id: 'office', group: 'tools', name: 'Editors for documents, spreadsheets and presentations', by: 'ONLYOFFICE, Euro-Office and CryptPad', from: 'GitHub', licence: 'AGPL 3', files: [...STRETCH.map(([at, size, sha]) => ({ url: OO, at, size, sha, un: 'zip', to: 'office' })), { url: X2T, size: 16730510, sha: '638483f21230b421e96ada49fdcac7fb62a5beccd4f989aa4ac0764672816ea1', un: 'zip', to: 'office/x2t' }], fills: [OFFICE], folder: 'office', whole: 608725432 },
  { id: 'ai-cutout', group: 'tools', name: 'Picture editor: remove the background', by: 'IS-Net and IMG.LY', from: 'Hugging Face', licence: 'Apache 2.0 and MIT', files: one(PAINT + 'model_quantized.onnx', [44229662, '3b21a6706dc8d6e4ba9f5b31ebc6940f6c785b58862e27bb25daa9dd4424b87f'], 'paint/background.onnx') },
  { id: 'ai-fill', group: 'tools', name: 'Picture editor: remove an object', by: 'MI-GAN by Picsart', from: 'Hugging Face', licence: 'MIT', files: one(PAINT + 'migan.onnx', [29546882, '593eba0b7e04730f1b61c0a3cbca68d97d8d6a7ff5c6a44a7b9d7fcd880fc5ae'], 'paint/inpaint.onnx') },
  ...Object.entries(SPEECH).map(([f, z]) => ({ id: 'asr-' + f, group: 'speech', name: 'Transcriber: ' + langs(f), by: 'Telegram', from: 'Hugging Face', licence: 'Apache 2.0', files: one(`${HF}${f}.tzf.gz`, z, `asr/${f}.tzf`, 'gz') })),
  ...Object.entries(TRANSLATE).map(([p, l]) => ({ id: 'mt-' + p, group: 'translate', name: `Translation from ${LANG[p.slice(0, 2)]} to ${LANG[p.slice(3)]}`, by: 'Mozilla', from: 'Mozilla', licence: 'MPL 2.0', files: l.map(([n, at, size, sha]) => ({ url: MOZ + at, list: MOZ_LIST, size, sha, to: `mt/${p}/${n}` })) })),
  ...Object.entries(VOICE).map(([v, [size, sha, name, licence, limit]]) => ({ id: 'voice-' + v, group: 'voice', name: 'Voice: ' + name, by: 'Piper', from: 'GitHub', licence, limit, files: one(`${TTS}${v}-int8.tar.bz2`, [size, sha], [[`vits-piper-${v}-int8/${v}.onnx`, `tts/${v}.onnx`], [`vits-piper-${v}-int8/tokens.txt`, `tts/${v}.tokens.txt`], [`vits-piper-${v}-int8/espeak-ng-data`, 'tts/espeak-ng-data']], 'tbz') }))
];
export const langs = f => [...new Set(SPEECH_LANGS.filter(l => l.file === f).map(l => l.name.split(' (')[0]))].join(', ');
export const VOICES = Object.entries(VOICE).map(([id, v]) => ({ id, name: v[2], lang: id.slice(0, 2) }));
export const MT_PAIRS = Object.keys(TRANSLATE);
// Every place a part fills, under the assets
export const places = p => p.fills || p.files.flatMap(f => typeof f.to === 'string' ? [f.to] : f.to.map(t => t[1]));
export const partSize = p => p.files.reduce((n, f) => n + f.size, 0);
export const mb = n => n < 1e9 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : (n / 1e9).toFixed(1) + ' GB';
