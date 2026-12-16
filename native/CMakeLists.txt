cmake_minimum_required(VERSION 3.25)

# REDnode's one version, shared by every part, is in VERSION at the repo root
# (tools/version.mjs sets it). The plugin reports it in its log and to RED4ext.
file(STRINGS "${CMAKE_CURRENT_SOURCE_DIR}/../VERSION" REDNODE_VERSION LIMIT_COUNT 1)
string(STRIP "${REDNODE_VERSION}" REDNODE_VERSION) # a checkout may give it a CR
project(REDnode VERSION ${REDNODE_VERSION} LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)

# RED4ext.SDK (MIT), pinned to game 2.51: the owner's fork, branch patch-2.51 (wopss/RED4ext.SDK
# pull request #241, in review, plus two fixes of the fork's), 2026-12-11; since REDnode 0.92.3 (2026-12-12)
# with pull request #246 too (psiberx: ISerializable's destructor takes the registry lock the game's way; the
# job functions called in the game) and one more fix of the fork's. Move back to WopsS's repository once
# both are merged. REDnode 0.92.2 used d2317b4fb46c4878247a08a33aeafd7fde2583e9; 0.91.0 and earlier used 5246e659d783e5834cc08a90e56c8932c9ed3449
# (game 2.5); 0.37.0 and earlier ad7277714ad30d6885d7050c5ba24fa0102f6920 (game 2.31).
# Header-only, so the plugin builds from a single translation unit.
set(RED4EXT_HEADER_ONLY ON CACHE BOOL "" FORCE)
FetchContent_Declare(
  red4ext_sdk
  GIT_REPOSITORY https://github.com/CyberbuildsAI/RED4ext.SDK.git
  GIT_TAG ccc12ca3e6e220d5140148e6f669ef90103aaf11
  SYSTEM
)
FetchContent_MakeAvailable(red4ext_sdk)

# miniaudio 0.11.25 (public domain or MIT-0), REDnode's own audio output (Sound API).
# One header; its own CMake project (tests, examples) is not built.
FetchContent_Declare(
  miniaudio
  GIT_REPOSITORY https://github.com/mackron/miniaudio.git
  GIT_TAG 9634bedb5b5a2ca38c1ee7108a9358a4e233f14d
  SOURCE_SUBDIR do-not-build
  SYSTEM
)
FetchContent_MakeAvailable(miniaudio)

add_library(REDnode SHARED
  src/main.cpp
  src/dump.cpp
  src/overlay/overlay.cpp
  src/overlay/link.cpp
  src/overlay/compositor.cpp
  src/overlay/input.cpp
  src/overlay/bridge.cpp
  src/overlay/reflect.cpp
  src/overlay/windows.cpp
  src/overlay/host.cpp
  src/overlay/gamestate.cpp
  src/overlay/audio.cpp
  src/overlay/faults.cpp
  src/overlay/opus.cpp
  src/overlay/soundtrace.cpp
  src/overlay/ink.cpp
  src/overlay/inkread.cpp
  src/overlay/pins.cpp
  src/overlay/surfaces.cpp
  src/overlay/gamepad.cpp
  src/overlay/worldnodes.cpp
  src/overlay/weather.cpp
  src/overlay/workspot.cpp
  src/overlay/bones.cpp
  src/overlay/inject.cpp
)
target_link_libraries(REDnode PRIVATE RED4ext::SDK d3d12 d3dcompiler)
target_include_directories(REDnode SYSTEM PRIVATE ${miniaudio_SOURCE_DIR})
target_compile_definitions(REDnode PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode PRIVATE /W4 /utf-8 /MP)
target_compile_definitions(REDnode PRIVATE
  REDNODE_VERSION="${PROJECT_VERSION}"
  REDNODE_VERSION_MAJOR=${PROJECT_VERSION_MAJOR}
  REDNODE_VERSION_MINOR=${PROJECT_VERSION_MINOR}
  REDNODE_VERSION_PATCH=${PROJECT_VERSION_PATCH})

# Stage the plugin with the same layout it has in the game folder:
# red4ext/plugins/REDnode/REDnode.dll and red4ext/plugins/REDnode/Scripts/*.reds
set(REDNODE_STAGE_DIR "${CMAKE_BINARY_DIR}/dist/red4ext/plugins/REDnode")
add_custom_command(
  TARGET REDnode POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${REDNODE_STAGE_DIR}/Scripts"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "$<TARGET_FILE:REDnode>" "${REDNODE_STAGE_DIR}/"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_CURRENT_SOURCE_DIR}/scripts" "${REDNODE_STAGE_DIR}/Scripts"
  # The world node registry (#24, worldnodes.cpp) is ported from RED Hot Tools (MIT): its license goes with the plugin.
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${CMAKE_CURRENT_SOURCE_DIR}/redswap/LICENSE-RedHotTools.txt" "${REDNODE_STAGE_DIR}/"
)

# REDswap: swaps archives into the running game (docs/world.md, "H3"). Its own RED4ext
# plugin, shipped beside REDnode: red4ext/plugins/REDswap/REDswap.dll. It has its own version,
# in redswap/redswap.json, and its own Nexus page (redswap/nexus). Its swap is ported from
# RED Hot Tools (MIT); the license is staged with it.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/redswap/redswap.json")
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/redswap/redswap.json" REDSWAP_JSON)
string(JSON REDSWAP_VERSION GET "${REDSWAP_JSON}" version)
string(REPLACE "." ";" REDSWAP_PARTS "${REDSWAP_VERSION}")
list(GET REDSWAP_PARTS 0 REDSWAP_MAJOR)
list(GET REDSWAP_PARTS 1 REDSWAP_MINOR)
list(GET REDSWAP_PARTS 2 REDSWAP_PATCH)
add_library(REDswap SHARED
  redswap/main.cpp
  redswap/swap.cpp
)
target_link_libraries(REDswap PRIVATE RED4ext::SDK)
target_compile_definitions(REDswap PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX
  REDSWAP_VERSION="${REDSWAP_VERSION}"
  REDSWAP_VERSION_MAJOR=${REDSWAP_MAJOR}
  REDSWAP_VERSION_MINOR=${REDSWAP_MINOR}
  REDSWAP_VERSION_PATCH=${REDSWAP_PATCH})
target_compile_options(REDswap PRIVATE /W4 /utf-8 /MP)

set(REDSWAP_STAGE_DIR "${CMAKE_BINARY_DIR}/dist/red4ext/plugins/REDswap")
add_custom_command(
  TARGET REDswap POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${REDSWAP_STAGE_DIR}"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "$<TARGET_FILE:REDswap>" "${REDSWAP_STAGE_DIR}/"
  COMMAND ${CMAKE_COMMAND} -E copy_if_different "${CMAKE_CURRENT_SOURCE_DIR}/redswap/LICENSE-RedHotTools.txt" "${REDSWAP_STAGE_DIR}/"
)

# Unit tests for code that does not need the game. Run by tools/build-native.ps1.
add_executable(REDnode_tests tests/windows_test.cpp src/overlay/windows.cpp)
target_link_libraries(REDnode_tests PRIVATE RED4ext::SDK)
target_compile_definitions(REDnode_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_json_tests tests/json_test.cpp)
target_compile_options(REDnode_json_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_audio_tests tests/audio_test.cpp)
target_include_directories(REDnode_audio_tests SYSTEM PRIVATE ${miniaudio_SOURCE_DIR})
target_compile_definitions(REDnode_audio_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX
  REDNODE_SOUNDS_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../packages/overlay/apps/sound-test/sounds")
target_compile_options(REDnode_audio_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_faults_tests tests/faults_test.cpp src/overlay/faults.cpp)
target_link_libraries(REDnode_faults_tests PRIVATE RED4ext::SDK)
target_compile_definitions(REDnode_faults_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_faults_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_opus_tests tests/opus_test.cpp src/overlay/opus.cpp)
target_link_libraries(REDnode_opus_tests PRIVATE RED4ext::SDK)
target_compile_definitions(REDnode_opus_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_opus_tests PRIVATE /W4 /utf-8)

add_executable(REDswap_table_tests tests/redswap_table_test.cpp)
target_compile_options(REDswap_table_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_pins_tests tests/pins_test.cpp)
target_compile_options(REDnode_pins_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_surface_tests tests/surface_test.cpp)
target_compile_options(REDnode_surface_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_weather_tests tests/weather_test.cpp)
target_compile_options(REDnode_weather_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_workspot_tests tests/workspot_test.cpp)
target_compile_options(REDnode_workspot_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_bones_tests tests/bones_test.cpp)
target_compile_definitions(REDnode_bones_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_bones_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_vtable_tests tests/vtable_test.cpp)
target_compile_definitions(REDnode_vtable_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_vtable_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_raygroups_tests tests/raygroups_test.cpp)
target_compile_options(REDnode_raygroups_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_gamepad_tests tests/gamepad_test.cpp)
target_compile_options(REDnode_gamepad_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_inject_tests tests/inject_test.cpp)
target_link_libraries(REDnode_inject_tests PRIVATE user32)
target_compile_options(REDnode_inject_tests PRIVATE /W4 /utf-8)

add_executable(REDnode_capture_tests tests/capture_test.cpp)
target_compile_definitions(REDnode_capture_tests PRIVATE WIN32_LEAN_AND_MEAN NOMINMAX)
target_compile_options(REDnode_capture_tests PRIVATE /W4 /utf-8)
