import { Component, computed, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { DocumentRow } from '../documents/document-row';
import { DocumentsService } from '../documents/documents.service';
import { Uploader } from '../documents/uploader';
import { formatBytes } from '../shared/format';
import { Icon, IconName } from '../shared/icon/icon';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, DocumentRow, Uploader, Icon],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit {
  protected readonly docs = inject(DocumentsService);
  private readonly auth = inject(AuthService);

  protected readonly firstName = computed(() => this.auth.user()?.name.trim().split(/\s+/)[0] ?? '');
  protected readonly recent = computed(() => this.docs.documents().slice(0, 4));
  protected readonly greeting = this.greetingForNow();

  protected readonly stats = computed<{ icon: IconName; label: string; value: string }[]>(() => [
    { icon: 'folder', label: 'Documents', value: String(this.docs.count()) },
    { icon: 'file', label: 'Pages', value: this.docs.totalPages().toLocaleString() },
    { icon: 'chart', label: 'Storage used', value: formatBytes(this.docs.totalBytes()) },
  ]);

  ngOnInit(): void {
    this.docs.load();
  }

  private greetingForNow(): string {
    const hour = new Date().getHours();
    return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }
}
