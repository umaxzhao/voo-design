import EditorLocalWeights from "./editor_local_weights.jsx";
import SettingsHy3dSwift from "./settings_hy3d_swift.jsx";
import SettingsLocalEngine from "./settings_local_engine.jsx";

export default function SettingsLocalModels() {
  return (
    <>
      <SettingsLocalEngine />
      <SettingsHy3dSwift />
      <EditorLocalWeights />
    </>
  );
}
