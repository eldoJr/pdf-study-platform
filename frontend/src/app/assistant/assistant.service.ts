import { Injectable, signal } from '@angular/core';

/** Lets any page open Ask Lumina, for example the "Ask Lumina" button on a document page. */
@Injectable({ providedIn: 'root' })
export class AssistantService {
  readonly open = signal(false);
}
