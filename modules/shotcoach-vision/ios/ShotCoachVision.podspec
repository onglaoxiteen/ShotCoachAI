require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'ShotCoachVision'
  s.version        = package['version'] || '1.0.0'
  s.summary        = package['description'] || 'ShotCoach Hybrid On-Device Apple Vision Engine'
  s.description    = package['description'] || 'ShotCoach Hybrid On-Device Apple Vision Engine'
  s.license        = package['license'] || 'MIT'
  s.author         = package['author'] || 'ShotCoach AI'
  s.homepage       = package['homepage'] || 'https://github.com/onglaoxiteen/ShotCoachAI'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/onglaoxiteen/ShotCoachAI.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'AudioToolbox', 'Vision', 'CoreImage', 'CoreMedia', 'CoreVideo', 'UIKit', 'ImageIO', 'UniformTypeIdentifiers'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
