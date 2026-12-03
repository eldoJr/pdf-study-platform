import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon } from '../shared/icon/icon';

@Component({
  selector: 'app-benefits',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  templateUrl: './benefits.html',
  styleUrl: './benefits.scss',
})
export class Benefits {}
