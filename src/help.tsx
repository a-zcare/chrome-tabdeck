import { useEffect, useState } from "react";
import { Modal, useText } from "./ui";

const steps: [string, string, string, string][] = [
  [
    "Bring your workspace",
    "Перенесите рабочее пространство",
    "Import nightTab, another supported export, HTML bookmarks, or choose a starter layout.",
    "Импортируйте nightTab, другой поддерживаемый экспорт или HTML-закладки либо начните с готовой раскладки.",
  ],
  [
    "Add your first site",
    "Добавьте первый сайт",
    "Paste a URL, review the suggested name and logo, then save. Appearance can be changed later.",
    "Вставьте URL, проверьте предложенные название и логотип и сохраните. Оформление можно поменять позже.",
  ],
  [
    "Search across sources",
    "Ищите по источникам",
    "Open “What to search” and choose notes or calendar. Use notes: interview, bookmarks: docker, calendar: tomorrow, tag:devops linux, or > new note.",
    "Откройте «Что искать» и выберите заметки или календарь. Примеры: заметки: интервью, закладки: docker, календарь: завтра, тег:devops linux или > новая заметка.",
  ],
  [
    "Panels and backups",
    "Панели и резервные копии",
    "Use the top controls to change profile and panels. Open Settings → Backup to export or restore your workspace.",
    "В верхней панели переключайте профиль и панели. Откройте Настройки → Резервная копия, чтобы экспортировать или восстановить данные.",
  ],
];
export default function Help({ close }: { close: () => void }) {
  const t = useText();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (globalThis.chrome?.storage?.local)
      void globalThis.chrome.storage.local
        .set({ helpProgress: step })
        .catch(() => {});
  }, [step]);
  const current = steps[step];
  return (
    <Modal
      title={t("Help and quick tour", "Помощь и краткое обучение")}
      close={close}
    >
      <div className="stack" aria-live="polite">
        <small>
          {t("Step", "Шаг")} {step + 1} / {steps.length}
        </small>
        <h2>{t(current[0], current[1])}</h2>
        <p>{t(current[2], current[3])}</p>
        <p className="muted">
          {t(
            "Keyboard: focus search with its configured key; use ↑/↓, Enter and Escape. Search the web is always a separate action.",
            "Клавиатура: откройте поиск настроенной клавишей; используйте ↑/↓, Enter и Escape. Поиск в интернете запускается отдельным действием.",
          )}
        </p>
        <div className="button-row">
          <button
            disabled={step === 0}
            onClick={() => setStep((v) => Math.max(0, v - 1))}
          >
            {t("Back", "Назад")}
          </button>
          <button
            className="primary"
            onClick={() =>
              step === steps.length - 1
                ? close()
                : setStep((v) => Math.min(steps.length - 1, v + 1))
            }
          >
            {step === steps.length - 1
              ? t("Done", "Готово")
              : t("Next", "Далее")}
          </button>
          <button onClick={() => setStep(0)}>
            {t("Restart tour", "Пройти снова")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
