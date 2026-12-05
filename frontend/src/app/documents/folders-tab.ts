import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ConfirmDialog } from '../shared/confirm-dialog/confirm-dialog';
import { pluralise } from '../shared/format';
import { Icon } from '../shared/icon/icon';
import { FolderDialog } from './folder-dialog';
import { Folder, FoldersService } from './folders.service';
import { AiOrb } from '../shared/ai-orb/ai-orb';

/** The Folders tab of the library: create, rename, delete and open folders. */
@Component({
  selector: 'app-folders-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AiOrb, RouterLink, Icon, FolderDialog, ConfirmDialog],
  templateUrl: './folders-tab.html',
  styleUrl: './folders-tab.scss',
})
export class FoldersTab implements OnInit {
  protected readonly api = inject(FoldersService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly folderDialog = viewChild.required(FolderDialog);
  private readonly deleteDialog = viewChild.required(ConfirmDialog);

  protected readonly count = pluralise;
  protected readonly mode = signal<'create' | 'rename'>('create');
  protected readonly target = signal<Folder | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly deleteBusy = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly notice = signal('');

  ngOnInit(): void {
    this.api.load();
    // "New folder" in the sidebar links here with ?new=1.
    if (this.route.snapshot.queryParamMap.get('new')) {
      void this.router.navigate([], { queryParams: { new: null }, queryParamsHandling: 'merge', replaceUrl: true });
      setTimeout(() => this.create());
    }
  }

  create(): void {
    this.mode.set('create');
    this.target.set(null);
    this.error.set(null);
    this.folderDialog().open();
  }

  protected rename(folder: Folder): void {
    this.mode.set('rename');
    this.target.set(folder);
    this.error.set(null);
    this.folderDialog().open(folder.name);
  }

  protected save(name: string): void {
    const folder = this.target();
    this.busy.set(true);
    this.error.set(null);
    const request = this.mode() === 'rename' && folder ? this.api.rename(folder.id, name) : this.api.create(name);
    request.subscribe({
      next: (saved) => {
        this.busy.set(false);
        this.folderDialog().close();
        this.notice.set(this.mode() === 'rename' ? `Folder renamed to ${saved.name}.` : `Folder ${saved.name} created.`);
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(
          err.status === 409 && typeof err.error?.detail === 'string'
            ? err.error.detail
            : err.status === 422
              ? 'Use a folder name of 1 to 60 characters.'
              : 'We could not save the folder. Please try again.',
        );
      },
    });
  }

  protected askToDelete(folder: Folder): void {
    this.target.set(folder);
    this.deleteError.set(null);
    this.deleteDialog().open();
  }

  protected confirmDelete(): void {
    const folder = this.target();
    if (!folder) return;
    this.deleteBusy.set(true);
    this.api.remove(folder.id).subscribe({
      next: () => {
        this.deleteBusy.set(false);
        this.deleteDialog().close();
        this.notice.set(`Folder ${folder.name} deleted. Its documents are still in your library.`);
      },
      error: () => {
        this.deleteBusy.set(false);
        this.deleteError.set('We could not delete this folder. Please try again.');
      },
    });
  }
}
