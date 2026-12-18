Pod::Spec.new do |s|
  s.name = 'AreunStore'
  s.version = '0.1.0'
  s.summary = 'Areun sandbox store observer'
  s.license = { :type => 'Proprietary' }
  s.author = 'Areun'
  s.homepage = 'https://github.com/sangwopark19/drip-chat'
  s.source = { :git => 'https://github.com/sangwopark19/drip-chat.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'StoreKit'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
end
