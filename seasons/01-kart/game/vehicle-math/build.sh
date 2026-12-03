#!/bin/sh
set -eu
cd "$(dirname "$0")"
cargo build --release --locked --target wasm32-unknown-unknown
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/vehicle_math.wasm" ../src/vehicle_math.wasm
