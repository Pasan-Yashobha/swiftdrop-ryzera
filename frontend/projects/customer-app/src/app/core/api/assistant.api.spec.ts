import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AssistantApi } from './assistant.api';

describe('AssistantApi', () => {
  let api: AssistantApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AssistantApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('starts a conversation without an id', () => {
    api.chat('Where is my parcel?', null).subscribe();
    const request = http.expectOne('/api/v1/assistant/chat');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ message: 'Where is my parcel?' });
  });

  it('continues a conversation with its id', () => {
    api.chat('And to Galle?', 'c-1').subscribe();
    expect(http.expectOne('/api/v1/assistant/chat').request.body).toEqual({
      message: 'And to Galle?',
      conversationId: 'c-1',
    });
  });

  it('forgets a conversation with DELETE', () => {
    api.forget('c 1').subscribe();
    expect(http.expectOne('/api/v1/assistant/conversations/c%201').request.method).toBe('DELETE');
  });
});
