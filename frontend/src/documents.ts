import { Component, inject, input, output, signal } from '@angular/core';
import { Api, errorMessage } from './api';
import type { DocumentInfo } from './models';

@Component({
  selector: 'app-documents',
  standalone: true,
  template: `
    @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
    @if (documents().length) {
      <ul class="my-2 flex flex-wrap gap-2" aria-label="Application documents">
        @for (document of documents(); track document.id) {
          <li><button type="button" class="secondary break-all" (click)="download(document)">{{ document.originalName }}</button></li>
        }
      </ul>
    }
    @if (allowUpload()) {
      <form class="my-3 flex flex-wrap items-end gap-2" (submit)="upload($event)">
        <label>Document (PDF, JPG, PNG, up to 10 MiB)
          <input class="max-w-full" name="document" type="file" accept=".pdf,.jpg,.jpeg,.png" required>
        </label>
        <button type="submit" [disabled]="uploading()">Upload</button>
      </form>
    }
  `,
})
export class Documents {
  private readonly api = inject(Api);
  readonly applicationId = input.required<string>();
  readonly documents = input<DocumentInfo[]>([]);
  readonly allowUpload = input(false);
  readonly uploaded = output<void>();
  readonly error = signal('');
  readonly uploading = signal(false);

  async upload(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    this.uploading.set(true);
    this.error.set('');
    try {
      await this.api.request(`/applications/${this.applicationId()}/documents`, { method: 'POST', body: new FormData(form) });
      form.reset();
      this.uploaded.emit();
    } catch (error) { this.error.set(errorMessage(error)); }
    finally { this.uploading.set(false); }
  }

  async download(document: DocumentInfo) {
    this.error.set('');
    try { await this.api.download(`/documents/${document.id}`, document.originalName); }
    catch (error) { this.error.set(errorMessage(error)); }
  }
}
