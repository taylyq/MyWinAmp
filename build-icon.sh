#!/bin/bash
set -e

echo "Compiling and running make-icon.swift..."
swift make-icon.swift

if [ ! -f "icon.png" ]; then
    echo "Error: icon.png was not generated!"
    exit 1
fi

echo "Creating icon.iconset directory..."
mkdir -p icon.iconset

echo "Generating resized icons using sips..."
sips -z 16 16     icon.png --out icon.iconset/icon_16x16.png > /dev/null
sips -z 32 32     icon.png --out icon.iconset/icon_16x16@2x.png > /dev/null
sips -z 32 32     icon.png --out icon.iconset/icon_32x32.png > /dev/null
sips -z 64 64     icon.png --out icon.iconset/icon_32x32@2x.png > /dev/null
sips -z 128 128   icon.png --out icon.iconset/icon_128x128.png > /dev/null
sips -z 256 256   icon.png --out icon.iconset/icon_128x128@2x.png > /dev/null
sips -z 256 256   icon.png --out icon.iconset/icon_256x256.png > /dev/null
sips -z 512 512   icon.png --out icon.iconset/icon_256x256@2x.png > /dev/null
sips -z 512 512   icon.png --out icon.iconset/icon_512x512.png > /dev/null
sips -z 1024 1024 icon.png --out icon.iconset/icon_512x512@2x.png > /dev/null

echo "Compiling icon.icns using iconutil..."
iconutil -c icns icon.iconset

echo "Cleaning up temporary files..."
rm -rf icon.iconset
rm -f make-icon.swift

echo "icon.icns created successfully!"
ls -l icon.icns
