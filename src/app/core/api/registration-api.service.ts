import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { RegisterUserRequest, RegisterUserResponse } from './models';

/** Direct 1:1 wrapper over POST /api/v1/registrations. */
@Injectable({ providedIn: 'root' })
export class RegistrationApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(APP_CONFIG);

  register(email: string, password: string, name: string): Observable<RegisterUserResponse> {
    const body: RegisterUserRequest = { email, password, name };
    return this.http.post<RegisterUserResponse>(`${this.config.apiBaseUrl}/api/v1/registrations`, body);
  }
}
