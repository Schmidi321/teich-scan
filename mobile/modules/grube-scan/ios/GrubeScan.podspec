Pod::Spec.new do |s|
  s.name           = 'GrubeScan'
  s.version        = '1.0.0'
  s.summary        = 'Scannt eine Teichgrube live mit dem LiDAR-Scanner'
  s.description    = 'Scannt eine Teichgrube live mit dem LiDAR-Scanner (ARKit Scene Reconstruction) und liefert das Netz als OBJ'
  s.license        = 'UNLICENSED'
  s.author         = 'Michael Schmidt'
  s.homepage       = 'https://fotoreich.eu'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'ARKit', 'SceneKit'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift}"
end
