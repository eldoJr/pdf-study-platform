import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SiteFooter } from '../shared/site-footer/site-footer';
import { SiteHeader } from '../shared/site-header/site-header';
import { Audience } from './audience';
import { Benefits } from './benefits';
import { Cta } from './cta';
import { Faq } from './faq';
import { FeatureTabs } from './feature-tabs';
import { Hero } from './hero';
import { HowItWorks } from './how-it-works';

@Component({
  selector: 'app-landing',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SiteHeader, SiteFooter, Hero, FeatureTabs, HowItWorks, Benefits, Audience, Faq, Cta],
  templateUrl: './landing.html',
})
export class Landing {}
