{{- /* The worker's pod, which is the same whichever engine runs it. An engine's own file includes it, and gives it the
settings that only that engine reads, as engineEnv. */}}
{{- define "worker.pod" }}
{{- $metricsPort := 9464 -}}
metadata:
  labels:
    app.kubernetes.io/instance: {{ .Release.Name }}
    app.kubernetes.io/component: worker
  annotations:
    # Where Prometheus finds the metrics
    prometheus.io/scrape: "true"
    prometheus.io/port: {{ $metricsPort | quote }}
spec:
  containers:
    - name: worker
      image: {{ required "Set image, the worker's image" .Values.image }}
      ports:
        # Stays first, since Restate's operator registers the first port when none is named restate
        - name: engine
          containerPort: {{ .Values.port }}
        - name: metrics
          containerPort: {{ $metricsPort }}
      readinessProbe:
        tcpSocket: { port: engine }
        # The engine can't reach it until it's ready, so this asks often
        periodSeconds: 1
      # Restarted when it stops answering. Kubernetes asks over HTTP/1, and Restate's SDK only answers HTTP/2.
      livenessProbe:
        httpGet: { path: /metrics, port: metrics }
      env:
        - name: PORT
          value: {{ .Values.port | quote }}
        - name: METRICS_PORT
          value: {{ $metricsPort | quote }}
        - name: ENGINE_URL
          value: {{ .Values.url | quote }}
        - name: RETENTION_DAYS
          value: {{ .Values.retentionDays | quote }}
        # Helm reads a number as a float, and would write a large one as 1e+06
        - name: HANDLER_TIMEOUT_MS
          value: {{ .Values.handlerTimeoutMs | int64 | quote }}
        - name: HEARTBEAT_MS
          value: {{ .Values.heartbeatMs | int64 | quote }}
        - name: OTEL_SERVICE_NAME
          value: {{ .Release.Name }}-worker
        - name: OTEL_EXPORTER_OTLP_ENDPOINT
          value: {{ .Values.global.tracesUrl | quote }}
        # The Service in the connector's chart
        - name: CONNECTOR_URL
          value: http://{{ .Release.Name }}-connector:{{ .Values.global.connectorPort }}
        - name: LOG_LEVEL
          value: {{ .Values.logLevel | quote }}
        {{- range $name, $value := .engineEnv }}
        - name: {{ $name }}
          value: {{ $value | quote }}
        {{- end }}
{{- end }}
