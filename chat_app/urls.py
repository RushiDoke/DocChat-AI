from django.urls import path
from .import views

urlpatterns = [
    path('', views.chat_home, name='chat_home'),
    path('upload-pdf/', views.upload_pdf, name='upload_pdf'),
    path('ask-query/', views.ask_query, name='ask_query'),
    path('clear-chat/', views.clear_chat, name='clear_chat'),
]
