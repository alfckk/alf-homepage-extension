import { useState } from 'preact/hooks';
import type { Folder } from '../storage/schema';
import { Modal } from './common';
import { t } from '../lib/i18n';

export function FolderNameDialog(props: { initial: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(props.initial);
  return (
    <Modal title={t('renameFolder')} onClose={props.onClose}>
      <form
        class="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) props.onSave(name.trim());
        }}
      >
        <label>
          <span>{t('folderName')}</span>
          <input name="folderName" type="text" autoFocus required value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <div class="form-actions">
          <button type="button" class="btn" onClick={props.onClose}>
            {t('cancel')}
          </button>
          <button type="submit" class="btn primary" disabled={!name.trim()}>
            {t('save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteFolderDialog(props: { folder: Folder; onConfirm: (mode: 'move-to-root' | 'delete-shortcuts') => void; onClose: () => void }) {
  return (
    <Modal title={t('deleteFolder')} onClose={props.onClose}>
      <p>{t('deleteFolderQuestion', props.folder.name, props.folder.shortcutIds.length)}</p>
      <div class="form-actions column">
        <button class="btn primary" autoFocus onClick={() => props.onConfirm('move-to-root')}>
          {t('moveShortcutsToGrid')}
        </button>
        <button class="btn danger" onClick={() => props.onConfirm('delete-shortcuts')}>
          {t('deleteWithShortcuts')}
        </button>
        <button class="btn" onClick={props.onClose}>
          {t('cancel')}
        </button>
      </div>
    </Modal>
  );
}
