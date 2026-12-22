// 자동 업데이트 점검용 '옛 버전' 설정: 버전 0.9.0, 받는 곳 localhost, 결과는 dist-old/. package.json 을 고치므로 qa.yml 에서만 쓴다.
const fs = require("fs"), p = JSON.parse(fs.readFileSync("package.json", "utf8"));
p.version = "0.9.0"; p.build.directories.output = "dist-old"; p.build.publish = { provider: "generic", url: "http://localhost:8124" };
fs.writeFileSync("package.json", JSON.stringify(p, null, 2));
