const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const dev = process.env.EXPO_PUBLIC_AREUN_PROFILE !== "production";
config.cacheVersion = dev ? "areun-dev" : "areun-production";
config.resolver.resolveRequest = (context, name, platform) => {
  if (dev && name === "./billing" && context.originModulePath.endsWith("/src/Wallet.tsx"))
    name = "./billing.development";
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
