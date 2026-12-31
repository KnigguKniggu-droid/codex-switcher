#!/bin/bash
# bash render.sh <workdir> 3120 300 200   preview: 936 40 16
cd "$(dirname "$0")"; B="/c/Program Files/Blender Foundation/Blender 5.3/blender.exe"; F="--factory-startup --python-exit-code 1"
"$B" -b $F -P scene.py -- "$1" "$2" "$3" "$4" > "$1.log" 2>&1 || { tail -20 "$1.log"; exit 1; }
"$B" -b $F -P exr2npy.py -- "$1" >> "$1.log" 2>&1 || exit 1
"$B" -b "$1/tide-ring.blend" --python-exit-code 1 -P mask.py -- "$1/mask.npy" 680 520 >> "$1.log" 2>&1 || { tail -20 "$1.log"; exit 1; }
python grade_deep.py "$1" "$1"
