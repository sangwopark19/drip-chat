const { withAppBuildGradle, withInfoPlist } = require("expo/config-plugins");

// 제출용 번들은 서명 없이 생성한 뒤 독립 검사를 거쳐 업로드 키로만 서명한다.
module.exports = function distribution(config) {
  withInfoPlist(config, (c) => {
    delete c.modResults.NSLocalNetworkUsageDescription;
    delete c.modResults.NSBonjourServices;
    c.modResults.NSAppTransportSecurity = { NSAllowsArbitraryLoads: false };
    return c;
  });
  return withAppBuildGradle(config, (c) => {
    const src = c.modResults.contents;
    const start = src.indexOf("release {", src.indexOf("buildTypes {"));
    if (start < 0 || !src.slice(start).includes("signingConfig signingConfigs.debug")) throw Error("release.signingConfig");
    c.modResults.contents = src.slice(0, start) + src.slice(start).replace("signingConfig signingConfigs.debug", "signingConfig null");
    return c;
  });
};
